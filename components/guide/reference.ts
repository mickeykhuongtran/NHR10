import manual from '../../docs/integration-manual.html?raw';
import { readCommands, plain } from './commands.mjs';

export type Payload = string | Record<string, any>;
export type Sample = { direction: 'send' | 'receive'; payload: Payload };
type Row = { label: string; support: string; contract: string; category: string; names: string[]; examples: Sample[] };
export type Command = Row & { title: string; id: string };
export const groups = {
  identity: 'Device', inventory: 'Inventory', settings: 'RF settings', write: 'Tag writing', system: 'System & files',
};

const titles: Record<string, string> = {
  DI: 'Device identity', GDN: 'Bluetooth name', SDN: 'Rename reader', GRI: 'Reader information',
  GB: 'Battery status', GT: 'Temperature', FCT: 'Factory mode',
  S: 'Start live scan', X: 'Stop scan or find', SB: 'Start Batch', XB: 'Stop and save Batch',
  F: 'Find a tag', GCAP: 'Scan capabilities', GMIX: 'Mixed capabilities', GSSTAT: 'Scan state & mask',
  SCN: 'Scenario scan', GTID: 'TID mode', RD: 'Read tag memory', tid_tags: 'Gen2 events',
  live_tags: 'Live reports', live_tag: 'Legacy tag event',
  GP: 'Transmit power', GF: 'Frequency region', 'SF custom': 'Custom frequency', GLP: 'RF link profile',
  GRP: 'Read RF settings', SRP: 'Apply RF settings', GQS: 'Q and session', GQP: 'Scan timing',
  GTF: 'TagFocus', STF: 'Save TagFocus', GCFG: 'Legacy settings error', BZ: 'Buzzer', TID: 'Legacy TID switches',
  WE: 'Replace EPC', WD: 'Write tag memory', POPUP: 'Display a message', UQ: 'Unpair device',
  SAVE: 'Batch save events', send_file: 'Download saved data',
};

// Only read local, versioned documentation. Offline scripts and styles never run in the app.
const doc = new DOMParser().parseFromString(manual, 'text/html');
const rows = readCommands(doc) as Row[];
export const commands: Command[] = Object.entries(titles).map(([id, title]) => {
  const row = rows.find(r => r.names[0] === id || r.label === id)!;
  return { ...row, title, id: id.replace(' ', '-') };
});
export const chapters = Array.from(doc.querySelectorAll('section:not(#commands)'), element => ({
  id: element.id, title: plain(element.querySelector('h2')), element, search: plain(element).toLowerCase(),
}));
export const topics = [...chapters, ...commands];
export type Topic = (typeof topics)[number];
export const isCommand = (topic: Topic): topic is Command => 'examples' in topic;

export function routeTopic() {
  const key = location.hash.slice(1).split('/')[0];
  const match = topics.find(t => t.id === key) ?? commands.find(t => t.names.includes(key));
  const chapter = doc.getElementById(key)?.closest('section')?.id;
  return match ?? chapters.find(t => t.id === chapter) ?? commands[0];
}

export const matches = (t: Topic, query: string) => {
  const text = isCommand(t)
    ? [t.title, t.label, t.contract, t.support, t.category, ...t.examples.map(sampleLabel), JSON.stringify(t.examples)].join(' ').toLowerCase()
    : t.search;
  const normalize = (s:string) => s.replace(/\s*\+\s*/g, '+');
  return normalize(query.trim().toLowerCase()).split(/\s+/).every(token => normalize(text).includes(token));
};
export const cmdOf = (payload: Payload) => typeof payload === 'string' ? payload : String(payload.cmd);
export function sampleLabel({ payload }: Sample) {
  if (typeof payload === 'string') return payload;
  const mode = payload.mode;
  if (mode === 'mixed' && payload.mem === 3) return 'EPC + User';
  if (payload.cmd === 'SCN') return ({ live: 'Live', batch: 'Batch', tid: 'TID', mixed: 'EPC + TID' } as Record<string,string>)[mode] ?? mode;
  return [payload.cmd, mode].filter(Boolean).join(' ');
}

export function variantIndex(item: Topic, key: string) {
  if (!isCommand(item)) return 0;
  const [command, variant] = key.split('/');
  const byLabel = item.examples.findIndex(s => sampleLabel(s).replace(/\s/g,'').toLowerCase() === key.replace(/\s/g,'').toLowerCase());
  if (byLabel >= 0) return byLabel;
  if (variant) return Math.max(0, item.examples.findIndex(sample => sampleLabel(sample).replaceAll(' ', '-') === variant));
  return Math.max(0, item.examples.findIndex(sample => cmdOf(sample.payload).toLowerCase() === command.toLowerCase()));
}

export const sampleKind = (sample?: Sample) => {
  if (sample?.direction === 'receive' || !sample) return 'Event';
  const cmd = cmdOf(sample.payload);
  if (['WE', 'WD', 'SDN', 'SP', 'SQS', 'SQP', 'SLP', 'TF', 'STF', 'SF', 'SRP', 'STID'].includes(cmd)) return 'Write';
  if (cmd.startsWith('G') || cmd === 'DI' || cmd === 'RD' || cmd === 'send_file') return 'Read';
  return 'Action';
};

// Illustrative replies, never populated from the connected reader or from customer tags.
const identity = { cmd:'DI', val:'NHR-10', id:'NHR10-001122A1B2C3', display_id:'A1B2C3', fw:'1.1.0-dev.28-ble.3', hw:'REV-C' };
const ok = { status: 'ok' };
const vn = { ...ok, mode: 'template', val: 'VN' };
const channels = { band: 27, min_ch: 0, max_ch: 7 };
const replies: Record<string, Record<string, unknown>> = {
  DI: identity, GDN: { val: 'HANDHELD A' }, SDN: { ...ok, val:'HANDHELD A' },
  GB: { voltage:8010, battery_mv:7990, level:83, valid:true, state:'NORMAL' },
  GRI: { ver:'2.8', type:113, power:15, freq:'VN', scntm:10, ant:1 }, GT: { val:32 },
  GCAP: { ...ok, scn:1, gsstat:1, modes:['live','batch'], prefix_bytes:16, power_max:30, q_max:15, session_auto:255, tf:1, goal:1, rd:1, rd_words:16, tid:1 },
  GMIX: { ...ok, mixed:1, mem:[2,3], words:8, min_ms:500, max_ms:60000 },
  GSSTAT: { ...ok, state:'idle', mode:'none', prefix_bytes:0, power:-1, q:-1, session:-1, tf:-1 },
  GMASK: { mem:1, adr:32, len:0 }, GTID:{...ok, mode:'epc', ptr:0, words:0},
  S:ok, X:ok, SB:ok, XB:{ ...ok, count:25 },
  GP:{ val:15 }, GLP:{ val:53 }, GRP:{val:'53,6,1,0'}, GQS:{q:6,session:1}, GTF:{val:0},
  GQP:{interval:30,dwell:2,times:0}, WE:ok, WD:ok, STF:ok, TF:ok, SQS:ok, SQP:ok,
};

export function responseExamples(p: Payload): Record<string, Payload> {
  if (typeof p === 'string') return {};
  const { cmd, mode, epc, mem, ptr, words } = p;
  switch (cmd) {
    case 'SCN': return {
      Started: {cmd, ...ok, mode, ...(mode==='mixed' && {mem}), ...(words && {ptr,words})},
      Stopped: {cmd:mode === 'batch' ? 'XB' : 'X', ...ok, ...(p.max_epcs && {count:p.max_epcs}), reason:p.max_epcs ? 'max_epcs':'duration_ms'},
      Busy: {cmd, status:'err',code:'busy'},
    };
    case 'RD': return {
      Success: {cmd, ...ok, epc, mem, ptr, words, data:'E2801160600002051234ABCD'},
      Error: {cmd, status:'err',code:'invalid_argument'},
    };
    case 'F': return { Found: {cmd, epc:p.val, rssi:-52}, Lost: {cmd, epc:p.val, rssi:-100} };
    case 'GF': return { Success: {cmd, ...vn, ...(mode === 'native' && channels)} };
    case 'SF': return mode === 'custom'
      ? { Verified: {...p, ...ok, val:'CUSTOM', ...channels, verified:true}, Rejected:{cmd,status:'err',code:'custom_region_unsafe'} }
      : { Verified: {cmd, ...vn, ...(mode === 'native' && channels), save:p.save, verified:true} };
    case 'SLP': case 'SP': return { Success: {cmd, ...ok, val:p.val} };
    case 'SAVE': return { Event: {cmd, mode:'batch', state:'saved',progress:100,written:25,total:25},
      Unsupported: {cmd, status:'err',code:'unsupported_command'} };
    default: return replies[cmd] ? { Success: {cmd, ...replies[cmd]} } : {};
  }
}

export const deviceFields = [
  ['val','Product model reported by the reader.'], ['id','Stable identifier for pairing and saved device records.'],
  ['display_id','Short identifier shown on the device.'], ['fw','Application firmware version. Use GRI for the RFID module.'],
  ['hw','Hardware revision. Check this before a firmware update.'],
];
export const fieldHints: Record<string,string> = {
  cmd:'Command identifier. Keep the exact spelling and case.', epc:'Full EPC of the target tag, in hexadecimal.',
  mode:'Operation variant for this request.', words:'Number of 16-bit words to read.', ptr:'Start address in 16-bit words.',
  mem:'Memory bank number. Check the supported banks for this operation.',
  new:'Replacement EPC in hexadecimal.', pwd:'Access password. This example contains a placeholder.',
  duration_ms:'Time limit in milliseconds.', max_epcs:'Stop after this many distinct EPCs.',
  save:'Persist this selection after power off.', min_ch:'First channel, inclusive.', max_ch:'Last channel, inclusive.',
  band:'EX10 frequency plan ID.', count:'Number of channels.', space_125khz:'Channel spacing in units of 125 kHz.',
  start_khz:'First channel center in kHz.', content:'Message shown on the reader.', time:'Duration in milliseconds.',
  beep:'Play the notification tone.', v:'Handshake version.',
};
