import { compare, valid } from 'semver';
import type { OtaInfo, OtaTransportKind } from './otaProtocol';

// A01 engineering versions have a separate, two-digit release sequence.
const a01 = (s: string) => /^nhr10-c-fct\.a01\.v(?!00)\d{2}$/.test(s);
const approvedA01 = new Map([
  ['nhr10-c-fct.a01.v01', 'f19ba31a4882bba60be97534d5aa75ec0deedff1233a8b64163eb2dd77c4ea60'],
  ['nhr10-c-fct.a01.v02', 'ee12c7f4d363ff07abe4c9e22382b7bee2a883c44ad4ba936f239e82484a4f1a'],
]);
export const MAX_OTA_IMAGE_SIZE = 3 * 1024 * 1024;
export interface OtaPackage {
  bytes: Uint8Array; manifest: Uint8Array; image: Uint8Array; size: number;
  version: string; project: string; imageHash: string; packageHash: string;
  source: 'engineering' | 'release'; name: string; releaseNotes?: string;
}
export const hex = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
export async function sha256(bytes: Uint8Array): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error('Firmware validation requires HTTPS or localhost and Web Crypto.');
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
}
function fixedText(bytes: Uint8Array): string {
  const end = bytes.indexOf(0);
  // Match firmware manifest validation, including safe descriptor text.
  if (end <= 0 || bytes.slice(end).some(b => b !== 0) || bytes.slice(0, end).some(b => b < 0x21 || b > 0x7e || b === 34 || b === 92))
    throw new Error('Invalid package text or zero padding.');
  return new TextDecoder().decode(bytes.slice(0, end));
}
export async function parsePackage(input: ArrayBuffer | Uint8Array, name = 'firmware.nhrota'): Promise<OtaPackage> {
  const bytes = (input instanceof Uint8Array ? input : new Uint8Array(input)).slice();
  if (bytes.length < 396) throw new Error('Package is truncated. Select a complete .nhrota file.');
  const view = new DataView(bytes.buffer);
  if (String.fromCharCode(...bytes.slice(0, 4)) !== 'NHR1' || bytes[4] !== 1 || bytes[5] !== 1 || bytes[6] !== 3 || bytes[7] !== 0)
    throw new Error('Not an NHR10-C REV-C .nhrota package. Raw BIN, ZIP and factory images are not supported.');
  const size = view.getUint32(8, true);
  if (size < 288 || size > MAX_OTA_IMAGE_SIZE || bytes.length !== 108 + size) throw new Error('Package size does not match the application image.');
  const version = fixedText(bytes.slice(44, 76)), project = fixedText(bytes.slice(76, 108));
  if (!valid(version) && !a01(version)) throw new Error('Package version must be a valid semantic version.');
  const image = bytes.slice(108);
  const imageHash = await sha256(image);
  if (imageHash !== hex(bytes.slice(12, 44))) throw new Error('Package image SHA-256 mismatch. Obtain a correct package.');
  const descriptor = new DataView(image.buffer);
  if (image[0] !== 0xe9 || descriptor.getUint16(12, true) !== 9 || descriptor.getUint32(32, true) !== 0xabcd5432 ||
      fixedText(image.slice(48, 80)) !== version || fixedText(image.slice(80, 112)) !== project)
    throw new Error('ESP32-S3 application descriptor does not match the package.');
  const packageHash = await sha256(bytes);
  if (a01(version) && approvedA01.get(version) !== packageHash)
    throw new Error('This A01 package is not an approved BLE maintenance build. Check its SHA-256.');
  return { bytes, manifest: bytes.slice(0, 108), image, size, version, project, imageHash, packageHash, source: 'engineering', name };
}
export function assertCompatible(pkg: OtaPackage, info: OtaInfo, transport: OtaTransportKind, allowDowngrade = false) {
  if (info.product !== 'NHR10-C' || info.hw !== 'REV-C' || info.protocol !== 1 || info.project !== pkg.project || pkg.size > info.slot_size)
    throw new Error('Package is incompatible with the device model, hardware, project or update slot.');
  if (info.charge_only !== false) throw new Error('Hold POWER for 1.5 seconds, then reconnect before updating.');
  if (info.ready !== true || info.pending !== false) throw new Error('Wait for device startup checks to finish, then prepare the update again.');
  if (!info.ota.split(',').map(s => s.trim()).includes(transport) || (transport === 'usb' && (info.usb !== 'webusb' || info.max_frame !== 512)))
    throw new Error(`This firmware does not support ${transport.toUpperCase()} OTA. Select a supported transport.`);
  const lab = a01(pkg.version);
  if (lab !== a01(info.fw))
    throw new Error('Use the Windows FCC console for migration between product and A01 firmware.');
  if (lab && (transport !== 'ble' || pkg.source !== 'engineering' || approvedA01.get(pkg.version) !== pkg.packageHash))
    throw new Error('Use an approved A01 maintenance file over Bluetooth.');
  if (!lab && !valid(info.fw)) throw new Error('Installed firmware version is not valid semver. Check device firmware support.');
  const ordering = lab ? Number(pkg.version.slice(-2)) - Number(info.fw.slice(-2)) : compare(pkg.version, info.fw);
  if (ordering === 0) throw new Error('This firmware version is already installed.');
  if (ordering < 0 && !(allowDowngrade && pkg.source === 'engineering')) throw new Error('Downgrade is disabled. Select a newer release or explicitly allow downgrade in Engineering mode.');
}
