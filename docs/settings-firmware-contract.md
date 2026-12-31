# Device settings: frontend fixes and firmware response contract

Source checked on 13/09/2026: `D:/Firmware-Develop/NHR-10-REVC`, branch `dev/ota-dev`. `DI.fw` identifies the ESP application (for example `1.1.0-dev.14`); `GRI.ver` identifies the purchased UHF module firmware (for example `2.8`). They are separate version fields. This web change does not flash the device.

## Fixed in the web controller

- Read/Apply buttons now have stable React component identities. BLE telemetry no longer remounts them and drops keyboard focus. Pending feedback occupies reserved space; it does not insert a banner or dim the entire settings form.
- A completed GATT write is only command delivery. Read waits for a valid reply. Apply waits for an acknowledgement, requests the corresponding GET, and compares the reported value with the submitted value. Each user operation emits one auto-dismiss notice and a retained diagnostic log.
- A missing acknowledgement after 1.5 seconds triggers read-back verification, for compatibility with firmware that does not acknowledge a successful SLP. Explicit firmware rejection or transport failure does not use this fallback. GET confirmation times out after 5 seconds. Disconnect/unmount cancels pending work. Scanning, tag writes and further settings commands cannot overlap a pending settings transaction.
- A status-only TF/STF acknowledgement no longer gets parsed as OFF. Only a valid `val: 0` or `val: 1` changes the displayed Tag Focus state.

## Existing firmware support

| Setting | Read request / successful reply | Apply request / current acknowledgement |
|---|---|---|
| RF power | `GP` → `GP` with numeric `val` | `SP` → `SP`, `status: ok` (sometimes includes `val`) |
| RF link profile | `GLP` → `GLP` with numeric `val` | `SLP` → `SLP`, `status: ok`, numeric `val`; legacy reply/read-back compatibility remains in the client |
| Q / Session | `GQS` → `GQS` with `q`, `session` | `SQS` → `SQS`, `status: ok` |
| Query parameters | `GQP` → `GQP` with `interval` in ms, `dwell`, `times` | `SQP` → `SQP`, `status: ok` |
| Tag Focus | `GTF` → `GTF` with `val: 0/1` | `TF` → `TF`, `status: ok`, without a value |
| Bluetooth name | `GDN` → `GDN` with string `val` | `SDN` → `SDN`, `status: ok`, string `val` |
| Region | `GF` → `GF`, `status: ok`, current module region | `SF` → `SF`, `status: ok`, for supported persistent presets |

Current extended-parameter and transport errors retain the originating command (`GQS/GQP/GTF`, etc.). The frontend retains generic `GCFG` compatibility for older module integrations. The firmware serializes module commands through matched responses, including shared opcodes and compound commands. The handlers are in `components/ble_service/ble_command_protocol.c`, `components/rfid_module/rfid_module.c` and `components/rfid_module/rfid_transaction.c`.

No firmware addition is required for the UI stability fix or normal feedback for the settings above. RF profile and Q/Session setters currently save to module flash, Query Parameter also saves, while TF applies a temporary setting and STF saves Tag Focus. A blanket claim that all Apply operations are temporary would be inaccurate.

## EX10 link profiles

The RF Link Profile and Combined RF parameters selectors use the EX10 Format 1 table in ZK SDK V6.8, UHF RFID Reader Series User Manual V2.25, section 8.4.31, printed page 85. BLF is the tag backscatter link frequency, separate from the regional carrier plan. Tari is the reference interval for reader-to-tag signaling.

| Profile ID | BLF (kHz) | Tag encoding | Tari (µs) | Preset |
|---:|---:|---|---:|---|
| 1 | 640 | Miller 2 | 7.5 | |
| 3 | 320 | Miller 2 | 20 | |
| 5 | 320 | Miller 4 | 20 | |
| 7 | 250 | Miller 4 | 20 | |
| 11 | 640 | FM0 | 7.5 | Quick |
| 12 | 320 | Miller 2 | 15 | |
| 13 | 160 | Miller 8 | 20 | Deep |
| 15 | 640 | Miller 4 | 7.5 | |
| 50 | 640 | FM0 | 6.25 | |
| 51 | 640 | Miller 2 | 6.25 | |
| 52 | 426 | FM0 | 15 | |
| 53 | 640 | Miller 4 | 7.5 | Standard |

The C# demo also lists extended Format 2 IDs. The current handheld setters use 6-bit IDs. Keep 15 and 53 distinct even though these three published fields match. Never truncate a 16-bit value or translate zero to a preset. Unknown readbacks cannot be applied from either menu. The separate FCC A01 profile selector retains its original choices.

Selecting an entry previews parameters. Apply sends SLP for an individual profile or SRP for the combined settings. Verify the returned value and perform a separate power-cycle check for persistence. Historical checks on a REV-C test reader cover 11, 13 and 53. Listing other IDs describes the SDK and does not establish module acceptance, RF measurements or performance.

## Current Region and Save limits

- On mix.1 select one of the 28 native templates. Verify the saved or temporary range with GF in native mode. Type 113 on EX10 2.8 accepts KOR indices 0–5. A module rejection is a failed transaction.
- On that module, Custom maps to an exact subset of the eight VN centers, 918750 through 922250 kHz in steps of 500 kHz. Another grid is blocked. Logical GF and native GF can describe the same subset differently. Earlier firmware can reject a plan or persistence flag.
- Read GRP to verify all four SRP values. Keep per-scan SCN overrides separate from persistent configuration. On reconnect during Batch, use GSSTAT and GB and defer RF polling until terminal SAVE.
- A general configuration `SAVE` command is still unsupported. It returns `status: err`, `code: unsupported_command`. Existing settings that save directly remain persistent; the `SAVE` JSON from `main/main.c` describes **batch inventory file progress**, not configuration persistence.
- Invalid arguments and unsupported commands now receive an error carrying the original command. During OTA, RF commands receive `code: updating`; the identity/name/battery reads `DI`, `GDN` and `GB` remain available. Use the dedicated upgrade screen for OTA. An error reply does not confirm a firmware change.

## BLE and OTA coexistence

RFID commands and file transfer retain service `0x00FF` with `FF01/FF02/FF03`. OTA uses separate 128-bit characteristics. The control app does not need to write to OTA characteristics to use RFID. Before switching from the updater to the controller, disconnect the updater's BLE session.

Settings synchronization waits for each GET terminal reply, with bounded timeout and session cancellation on an ambiguous timeout. Initial connection and reconnect expose ready controls and enable polling only after synchronization finishes. A single read causing the device to power off is still a firmware/hardware fault to diagnose; client pacing and correct telemetry do not establish its cause.

## Recommended protocol improvements

1. Add a request identifier, echoed unchanged in the terminal reply. This requires a matching frontend update: the current implementation correlates by command and permits one user settings transaction at a time. Identifiers distinguish late replies from a retried request for the same command.
2. Extend GCAP and GMIX to advertise supported regions and persistence semantics in a capability response so the UI can disable unavailable features without guessing from the firmware version string.

Validation should include module rejection, invalid input, missing response, a read-back different from the requested value, disconnect during Apply, repeated reads, persistence failure, and batch SAVE notifications interleaved with configuration handling. UI tests use simulated replies; RF operation and persistence across a power cycle require hardware verification.
