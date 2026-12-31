/** FF01 extensions. The default EPC controls continue to use S, SB, X and XB. */
export type Wire = { cmd: string; [key: string]: unknown };
export type Capabilities = { scn?: number; goal?: number; rd?: number; tid?: number; mixed?: number; gsstat?: number };
export type InventoryMode = 'live' | 'batch' | 'tid' | 'mixed';
export type AdvancedSpec = { mode: 'tid' | 'mixed'; mem: 2 | 3; ptr: number; words: number; duration_ms: number };
export const scanModes = { epc: 'EPC', paired: 'EPC + TID', tid: 'TID only', user: 'EPC + User' } as const;
export type ScanMode = keyof typeof scanModes;
export type TimedMode = Exclude<ScanMode, 'epc'>;
export const timedMode = (spec: AdvancedSpec): TimedMode =>
  spec.mode === 'tid' ? 'tid' : spec.mem === 3 ? 'user' : 'paired';
export const canInventory = (mode: ScanMode, caps?: Capabilities) =>
  mode === 'epc' || (mode === 'tid' ? caps?.tid : caps?.mixed) === 1;

export type Report = { epc: string; value: string; signal: number; delta: number; total: number };
export type Frame = { cmd: 'tid_tags' | 'mixed_tags'; seq: number; rows: Report[]; mem?: number; ptr?: number; words?: number };
export type SessionOptions = Partial<Record<'power' | 'q' | 'session' | 'tf' | 'max_epcs' | 'duration_ms' | 'prefix', string>>;

export const bands = {
  ALL:[0,60], CN2:[1,19], US:[2,49], KOR:[3,31], ETSI:[4,14], UA:[6,6], CN1:[8,19], EU3:[9,3],
  US3:[12,52], HK:[16,9], TW:[17,13], ETSI_UPPER:[18,2], MY:[19,7], BR:[21,34], TH:[22,9], SG:[23,9],
  AU:[24,9], IN:[25,3], UY:[26,22], VN:[27,7], IL:[28,0], ID:[29,3], NZ:[30,9], JP:[31,3],
  PE:[32,22], RU:[33,3], ZA:[34,16], PH:[35,3],
} as const;
export type Band = keyof typeof bands;
export const isBand = (name: string): name is Band => Object.prototype.hasOwnProperty.call(bands, name);
export const lastChannel = (band: Band, ex10_28: boolean) => band === 'KOR' && ex10_28 ? 5 : bands[band][1];
export const supportsNative = (fw = '') => /^1\.1\.0-dev\.(27-(region|session|goal|hh|freq)|28-)/.test(fw);
export const supportsSessions = (fw = '') => /^1\.1\.0-dev\.(27-(session|goal|hh|freq)|28-)/.test(fw);
export const supportsMixedQuery = (fw = '') => /^1\.1\.0-dev\.28-mix\./.test(fw);
export const vnGrid = (first: number, count: number, step: number) =>
  first >= 918750 && (first - 918750) % 500 === 0 && (count === 1 || step === 4)
  && count >= 1 && first + (count - 1) * 500 <= 922250;

function requireValue(ok: boolean, message: string): asserts ok {
  if (!ok) throw new Error(message);
}

function numberIn(value: string | number, min: number, max: number, label: string) {
  const n = Number(value);
  requireValue(/^\d+$/.test(String(value)) && Number.isInteger(n) && n >= min && n <= max,
    label + ' must be an integer from ' + min + ' to ' + max + '.');
  return n;
}

export function scenario(mode: 'live' | 'batch', values: SessionOptions, caps: Capabilities): Wire {
  requireValue(caps.scn === 1, 'This reader has not confirmed Scenario support.');
  const out: Wire = { cmd: 'SCN', mode };
  if (values.prefix) {
    requireValue(/^(?:[a-f\d]{2}){1,16}$/i.test(values.prefix), 'Prefix requires 1–16 whole hex bytes.');
    out.prefix = values.prefix.toUpperCase();
  }
  const limits = { power: [0,30], q: [0,15], session: [0,255], tf: [0,1],
    duration_ms: [100,3600000], max_epcs: [1,mode === 'live' ? 1024 : 25000] };
  for (const key of Object.keys(limits) as (keyof typeof limits)[]) {
    const v = values[key];
    if (v === undefined || v === '') continue;
    if (key === 'duration_ms' || key === 'max_epcs') requireValue(caps.goal === 1, 'Stop goals require goal support.');
    out[key] = numberIn(v, limits[key][0], limits[key][1], key);
  }
  requireValue(out.session === undefined || [0,1,2,3,255].includes(Number(out.session)), 'Session must be S0–S3 or Auto.');
  return out;
}

export function advancedCommand(spec: AdvancedSpec, caps: Capabilities): Wire {
  const { mode, mem, ptr, words, duration_ms } = spec;
  requireValue(mode === 'mixed' ? caps.mixed === 1 && (mem === 2 || mem === 3)
    : mode === 'tid' && caps.tid === 1 && mem === 2, 'Inventory mode unavailable on this reader.');
  numberIn(ptr, 0, 65535, 'First word');
  numberIn(words, 1, 8, 'Word count');
  requireValue(ptr + words <= 65536, 'Read crosses word 65535.');
  numberIn(duration_ms, mode === 'tid' ? 100 : 500, 60000, 'Duration');
  return { cmd:'SCN', mode, ...(mode === 'mixed' ? { mem } : {}), ptr, words, duration_ms };
}

export function readCommand(epc: string, mem: number, ptr: number, words: number, caps: Capabilities) {
  requireValue(caps.rd === 1, 'Memory read unavailable on this reader.');
  requireValue(/^(?:[a-f\d]{4}){1,8}$/i.test(epc), 'Enter a full EPC of 1–8 hex words.');
  numberIn(mem, 1, 3, 'Bank');
  numberIn(ptr, 0, 255, 'First word');
  numberIn(words, 1, 16, 'Word count');
  requireValue(ptr + words <= 256, 'Read crosses word 255.');
  return { cmd:'RD', epc:epc.toUpperCase(), mem, ptr, words };
}

export function readResult(command: ReturnType<typeof readCommand>, reply: Wire) {
  const data = reply.data;
  requireValue(reply.status === 'ok' && Object.entries(command).every(([key, v]) => reply[key] === v)
    && typeof data === 'string' && /^[\da-f]+$/i.test(data) && data.length === command.words * 4,
  'Read reply does not match the target or word range.');
  return data.toUpperCase();
}

/** Decode an entire frame or reject it. Never route bank data to the EPC table. */
export function decodeAdvanced(view: DataView): Frame {
  const need = (at: number) => requireValue(at <= view.byteLength, 'Truncated Gen2 record.');
  need(9);
  const type = view.getUint8(3);
  const count = view.getUint8(8);
  requireValue(view.getUint16(0) === 0x4e48 && view.getUint8(2) === 1 &&
    (type === 2 || type === 3) && count > 0, 'Invalid Gen2 header.');
  const frame: Frame = { cmd: type === 2 ? 'tid_tags' : 'mixed_tags', seq:view.getUint32(4,true), rows:[] };
  let pos = 9;
  if (type === 3) {
    need(13);
    frame.mem = view.getUint8(9);
    frame.ptr = view.getUint16(10,true);
    frame.words = view.getUint8(12);
    requireValue([2,3].includes(frame.mem) && frame.words > 0 && frame.words <= 8
      && frame.ptr + frame.words <= 65536, 'Invalid mixed memory range.');
    pos = 13;
  }
  function hex(size: number) {
    need(pos + size);
    let out = '';
    for (let j=0; j<size; j++) out += view.getUint8(pos++).toString(16).padStart(2,'0');
    return out.toUpperCase();
  }
  for (let i=0; i<count; i++) {
    need(pos+1);
    const size = view.getUint8(pos++);
    requireValue(size > 0 && size <= 16 && (type !== 2 || size % 2 === 0), 'Invalid identifier length.');
    const id = hex(size);
    const value = type === 2 ? id : hex(frame.words! * 2);
    need(pos+7);
    const delta = view.getUint16(pos+1,true), total = view.getUint32(pos+3,true);
    requireValue(delta > 0 && total >= delta, 'Invalid read counts.');
    frame.rows.push({ epc:type === 2 ? '' : id, value, signal:view.getInt8(pos), delta, total });
    pos += 7;
  }
  requireValue(pos === view.byteLength, 'Unexpected bytes after Gen2 frame.');
  return frame;
}

export class ReportTable {
  readonly entries = new Map<string, Report>();
  next = 0;
  gaps = 0;
  restarts = 0;
  private readonly lastTotals = new Map<string, number>();
  private previousSequence?: number;
  constructor(readonly spec: AdvancedSpec) {}
  append(frame: Frame) {
    const { mode, mem, ptr, words } = this.spec;
    requireValue((mode === 'tid' ? frame.cmd === 'tid_tags' : frame.cmd === 'mixed_tags'
      && frame.mem === mem && frame.ptr === ptr && frame.words === words)
      && frame.rows.every(r => r.value.length === words * 4), 'Unexpected inventory mode or range.');
    if (this.previousSequence === frame.seq) return;
    this.previousSequence = frame.seq;
    if (frame.seq !== this.next) this.gaps++;
    this.next = (frame.seq + 1) >>> 0;
    for (const row of frame.rows) {
      const key = row.epc + '/' + row.value;
      requireValue(this.entries.has(key) || this.entries.size < 1024, 'Result capacity reached.');
      // A sparse tag may get a fresh reader counter after a busy interval.
      // Keep each received delta, including 1 -> 1 in a later frame.
      const last = this.lastTotals.get(key);
      const previous = this.entries.get(key)?.total ?? 0;
      const increase = last === undefined ? row.total : row.total - last;
      if (increase < row.delta) this.restarts++;
      this.lastTotals.set(key, row.total);
      this.entries.set(key, {...row, total:previous + Math.max(row.delta, increase)});
    }
  }
}
