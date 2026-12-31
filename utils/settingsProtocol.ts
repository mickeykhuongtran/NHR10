import { bands, isBand } from './gen2';
import { RegionBandSelection } from '../types';
import { assertValidBleDeviceName } from './deviceName';

export interface SettingValues {
  power: number;
  'device-name': string;
  profile: number;
  'q-session': { q: number; session: number };
  'query-params': { interval: number; dwell: number; append: number };
  'tag-focus': boolean;
  'saved-focus': boolean;
  baseband: {profile:number; q:number; session:number; target:number};
  'region-band': { selection: RegionBandSelection; startKHz: number; count: number; space125KHz: number; save: boolean; extended?: boolean; range?: [number,number] };
}
export type SettingId = keyof SettingValues;
export type SettingsRequest = { id: SettingId; mode: 'read'; extended?: boolean }
  | { [K in SettingId]: { id: K; mode: 'apply'; value: SettingValues[K] } }[SettingId]
  | { id: 'config'; mode: 'save' };
export type SettingReading = Record<string, string | number | boolean>;
export type DeviceCommand = { cmd: string; [key: string]: unknown };
export const SETTING_META: Record<SettingId, { title: string; get: string; set: string; setReplies: string[] }> = {
  power: { title: 'RF power', get: 'GP', set: 'SP', setReplies: ['SP'] },
  'device-name': { title: 'Bluetooth device name', get: 'GDN', set: 'SDN', setReplies: ['SDN'] },
  profile: { title: 'RF link profile', get: 'GLP', set: 'SLP', setReplies: ['SLP', 'GLP'] },
  'q-session': { title: 'EPC Gen2', get: 'GQS', set: 'SQS', setReplies: ['SQS'] },
  'query-params': { title: 'Query parameters', get: 'GQP', set: 'SQP', setReplies: ['SQP'] },
  baseband: { title: 'RF parameters', get:'GRP', set:'SRP', setReplies:['SRP'] },
  'saved-focus': { title:'Saved TagFocus', get:'GTF', set:'STF', setReplies:['STF'] },
  'tag-focus': { title: 'Tag Focus', get: 'GTF', set: 'TF', setReplies: ['TF'] },
  'region-band': { title: 'RFID region band', get: 'GF', set: 'SF', setReplies: ['SF'] },
};
export const isSettingsError = (data: any) => ['err', 'error', 'failed'].includes(String(data.status ?? '').toLowerCase()) || data.ok === false;
const number = (value: unknown): number | null => {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};
const integer = (value: unknown, min: number, max: number): number | null => {
  const parsed = number(value);
  return parsed !== null && Number.isInteger(parsed) && parsed >= min && parsed <= max ? parsed : null;
};

/** A status-only ACK is not a reading and must not overwrite a draft with defaults. */
export function parseSettingReading(id: SettingId, data: any): SettingReading | null {
  if (isSettingsError(data)) return null;
  switch (id) {
    case 'power': { const val = integer(data.val ?? data.power ?? data.pwr, 0, 33); return val === null ? null : { val }; }
    case 'profile': { const val = integer(data.val ?? data.profile ?? data.linkProfile ?? data.link_profile, 0, 63); return val === null ? null : { val }; }
    case 'device-name': {
      try { assertValidBleDeviceName(data.val); return { val: data.val }; } catch { return null; }
    }
    case 'baseband': {
      if (typeof data.val !== 'string' || !/^\d+,\d+,\d+,[01]$/.test(data.val)) return null;
      const [profile,q,session,target] = data.val.split(',').map(Number);
      return profile <= 63 && q <= 15 && [0,1,2,3,255].includes(session) ? {profile,q,session,target} : null;
    }
    case 'saved-focus':
    case 'tag-focus': { const val = integer(data.val, 0, 1); return val === null ? null : { val }; }
    case 'q-session': {
      const parts = typeof data.val === 'string' ? data.val.split(',') : [];
      const q = integer(data.q ?? parts[0], 0, 15), session = integer(data.session ?? parts[1], 0, 255);
      return q === null || session === null || (session > 3 && session !== 255) ? null : { q, session };
    }
    case 'query-params': {
      const parts = typeof data.val === 'string' ? data.val.split(',') : [];
      const interval = integer(data.interval ?? parts[0], 0, 2550), dwell = integer(data.dwell ?? parts[1], 0, 255), append = integer(data.times ?? data.append ?? parts[2], 0, 255);
      return interval === null || dwell === null || append === null ? null : { interval, dwell, append };
    }
    case 'region-band': {
      const val = String(data.val ?? '').toUpperCase();
      const startKHz = integer(data.start_khz ?? data.start, 840000, 960000), count = integer(data.count, 1, 255), space125KHz = integer(data.space_125khz ?? data.space, 1, 255);
      if (String(data.mode).toLowerCase() === 'custom' || val === 'CUSTOM') {
        return startKHz === null || count === null || space125KHz === null ? null : { val, startKHz, count, space125KHz };
      }
      if (!isBand(val)) return null;
      if (data.band === undefined && data.mode !== 'native') return { val };
      const [band, end] = bands[val];
      const min = integer(data.min_ch, 0, end), max = integer(data.max_ch, 0, end);
      if (data.band !== band || min === null || max === null || min > max) return null;
      return { val, band, min, max, mode: data.mode };
    }
  }
}

export function describeSetting(id: SettingId, reading: SettingReading): string {
  switch (id) {
    case 'power': return `${reading.val} dBm`;
    case 'profile': return `profile ${reading.val}`;
    case 'baseband': return [reading.profile,reading.q,reading.session,reading.target].join(', ');
    case 'saved-focus':
    case 'tag-focus': return reading.val === 1 ? 'On' : 'Off';
    case 'q-session': return `Q ${reading.q}, session S${reading.session}`;
    case 'query-params': return `interval ${reading.interval} ms, dwell ${reading.dwell}, append ${reading.append}`;
    case 'region-band': return reading.startKHz !== undefined ? `${reading.startKHz} kHz, ${reading.count} channels, spacing ${Number(reading.space125KHz) * 125} kHz` : reading.band !== undefined ? String(reading.val) + ' · channels ' + reading.min + '–' + reading.max : String(reading.val);
    default: return String(reading.val);
  }
}

export function prepareSettingApply(request: Extract<SettingsRequest, { mode: 'apply' }>): { command: DeviceCommand; expected: SettingReading } {
  const cmd = SETTING_META[request.id].set;
  switch (request.id) {
    case 'power':
    case 'profile': return { command: { cmd, val: request.value }, expected: { val: request.value } };
    case 'device-name': assertValidBleDeviceName(request.value); return { command: { cmd, val: request.value }, expected: { val: request.value } };
    case 'baseband': {
      const {profile,q,session,target}=request.value;
      return {command:{cmd,val:[profile,q,session,target].join(',')},expected:request.value};
    }
    case 'saved-focus':
    case 'tag-focus': return { command: { cmd, val: request.value ? 1 : 0 }, expected: { val: request.value ? 1 : 0 } };
    case 'q-session': return { command: { cmd, val: `${request.value.q},${request.value.session}` }, expected: request.value };
    case 'query-params': return { command: { cmd, val: `${request.value.interval},${request.value.dwell},${request.value.append}` }, expected: request.value };
    case 'region-band': {
      const { selection, startKHz, count, space125KHz, save } = request.value;
      if (request.value.range && selection !== 'Custom') {
        const [min, max] = request.value.range;
        const [band, end] = bands[selection];
        if (!Number.isInteger(min) || !Number.isInteger(max) || min < 0 || max > end || max < min)
          throw new Error('Check channel limits for this band.');
        return {command:{cmd, mode:'native', band, min_ch:min, max_ch:max, save},
          expected:{val:selection, band, min, max}};
      }
      if (request.value.extended && selection !== 'Custom') {
        return {command:{cmd, val:selection, save}, expected:{val:selection, mode:'template', band:bands[selection][0]}};
      }
      return selection === 'Custom'
        ? { command: { cmd, mode: 'custom', start_khz: startKHz, count, space_125khz: space125KHz, save }, expected: { startKHz, count, space125KHz } }
        : { command: { cmd, val: selection, save }, expected: { val: selection } };
    }
  }
}
