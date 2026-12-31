import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ConnectionStatus } from '../types';

let ble: typeof import('../services/bleService').bleService;
let cmd: EventTarget & { value?: DataView; writeValueWithResponse: ReturnType<typeof vi.fn> };
let device: EventTarget & { name: string; id: string; gatt: any };
let connectionStatus: ReturnType<typeof vi.fn<(status: ConnectionStatus, reason?: string) => void>>;
let firmware: string;
let writes: string[];
let onWrite: (data: any) => Promise<void> | void;

function notify(data: object) {
  const encoded = new TextEncoder().encode(JSON.stringify(data));
  cmd.value = new DataView(encoded.buffer);
  cmd.dispatchEvent(new Event('characteristicvaluechanged'));
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  ({ bleService: ble } = await import('../services/bleService'));
  firmware = '1.1.0-dev.14';
  writes = [];
  onWrite = () => undefined;
  cmd = Object.assign(new EventTarget(), {
    properties: { write: true, notify: true },
    startNotifications: vi.fn(async () => cmd),
    writeValueWithResponse: vi.fn(async (bytes: Uint8Array) => {
      const data = JSON.parse(new TextDecoder().decode(bytes));
      writes.push(data.cmd);
      if (data.cmd === 'DI') {
        notify({ cmd: 'DI', val: 'NHR-10', id: 'NHR10-28848586593C', display_id: '86593C', fw: firmware, hw: 'REV-C' });
      }
      await onWrite(data);
    }),
  });
  device = Object.assign(new EventTarget(), { name: 'NHR10-86593C', id: 'scanner', gatt: null as any });
  device.gatt = {
    connected: false,
    connect: vi.fn(async () => { device.gatt.connected = true; return device.gatt; }),
    disconnect: vi.fn(() => { device.gatt.connected = false; device.dispatchEvent(new Event('gattserverdisconnected')); }),
    getPrimaryService: vi.fn(async () => ({ getCharacteristic: vi.fn(async () => cmd) })),
  };
  Object.defineProperty(navigator, 'bluetooth', { configurable: true, value: { requestDevice: vi.fn(async () => device) } });
  connectionStatus = vi.fn();
  ble.setCallbacks(vi.fn(), vi.fn(), vi.fn(), connectionStatus);
  await ble.connect();
  writes = [];
});

afterEach(() => {
  ble.disconnect();
  vi.useRealTimers();
});

it('waits for the matching GET reply after ATT acceptance before writing another command', async () => {
  const complete = vi.fn();
  const first = ble.getProfile().then(complete);
  const second = ble.getQSession();
  await vi.advanceTimersByTimeAsync(500);
  expect(writes).toEqual(['GLP']);
  expect(complete).not.toHaveBeenCalled();
  notify({ cmd: 'GB', voltage: 8200, state: 'NORMAL' });
  await vi.advanceTimersByTimeAsync(100);
  expect(writes).toEqual(['GLP']);
  notify({ cmd: 'GLP', val: 53 });
  await vi.advanceTimersByTimeAsync(100);
  expect(writes).toEqual(['GLP', 'GQS']);
  notify({ cmd: 'GQS', q: 4, session: 1 });
  await Promise.all([first, second]);
  expect(complete).toHaveBeenCalledOnce();
});

it('accepts a reply delivered before the browser resolves the ATT write', async () => {
  onWrite = data => { if (data.cmd === 'GP') notify({ cmd: 'GP', val: 23 }); };
  const read = ble.getPower();
  await vi.advanceTimersByTimeAsync(100);
  await expect(read).resolves.toBeUndefined();
});

it('reports updating errors and drains the write before allowing the next command', async () => {
  let finishWrite!: () => void;
  onWrite = data => {
    if (data.cmd === 'GP') {
      notify({ cmd: 'GP', status: 'err', code: 'updating' });
      return new Promise<void>(resolve => { finishWrite = resolve; });
    }
  };
  const failed = ble.getPower().catch(error => error);
  const next = ble.getBattery();
  await vi.advanceTimersByTimeAsync(100);
  expect(writes).toEqual(['GP']);
  finishWrite();
  await vi.advanceTimersByTimeAsync(100);
  expect((await failed).message).toMatch(/Firmware update in progress/);
  expect(writes).toEqual(['GP', 'GB']);
  notify({ cmd: 'GB', voltage: 8200, state: 'NORMAL' });
  await next;
});

it('ends a timed-out session and cancels queued reads without automatically retrying RF', async () => {
  const first = ble.getProfile().catch(error => error);
  const second = ble.getQSession().catch(error => error);
  await vi.advanceTimersByTimeAsync(3200);
  expect((await first).message).toMatch(/GLP: no firmware response/);
  expect((await second).message).toMatch(/cancelled/);
  expect(writes).toEqual(['GLP']);
  expect(device.gatt.disconnect).toHaveBeenCalledOnce();
  expect(connectionStatus).toHaveBeenCalledWith('error', expect.stringContaining('GLP'));
  await vi.advanceTimersByTimeAsync(10000);
  expect(device.gatt.connect).toHaveBeenCalledOnce();
});

it('bounds a GET even when its GATT write never resolves', async () => {
  onWrite = () => new Promise<void>(() => undefined);
  const read = ble.getProfile().catch(error => error);
  await vi.advanceTimersByTimeAsync(3200);
  expect((await read).message).toMatch(/no firmware response/);
  expect(device.gatt.connected).toBe(false);
});

it('cancels a pending GET on manual disconnect and does not send the queued command', async () => {
  const first = ble.getProfile().catch(error => error);
  const second = ble.getQSession().catch(error => error);
  await vi.advanceTimersByTimeAsync(100);
  ble.disconnect();
  expect((await first).message).toMatch(/link closed/);
  expect((await second).message).toMatch(/cancelled/);
  expect(writes).toEqual(['GLP']);
});

it('prioritizes the device unpair ACK over a pending GET', async () => {
  const first = ble.getProfile().catch(error => error);
  const second = ble.getQSession().catch(error => error);
  await vi.advanceTimersByTimeAsync(100);
  notify({ cmd: 'UQ', v: 1 });
  await vi.advanceTimersByTimeAsync(1);
  expect(writes).toEqual(['GLP', 'UA']);
  expect((await first).message).toMatch(/unpair/);
  expect((await second).message).toMatch(/cancelled/);
});

it('waits for scan confirmation and preserves setter readback semantics', async () => {
  const start = ble.startScan();
  await vi.advanceTimersByTimeAsync(100);
  notify({cmd:'S',status:'ok'});
  await expect(start).resolves.toBeUndefined();
  const power = ble.setPower(20);
  await vi.advanceTimersByTimeAsync(100);
  await expect(power).resolves.toBeUndefined();
  expect(writes).toEqual(['S', 'SP']);
});

it('grants the OTA service in the original picker and lends the same GATT connection', async () => {
  const options = (navigator as any).bluetooth.requestDevice.mock.calls[0][0];
  expect(options.optionalServices).toContain('4e485200-10c0-4a01-8a01-000000000001');
  const session = await ble.acquireOtaSession();
  expect(session.canonicalId).toBe('NHR10-28848586593C');
  expect(await session.getServer()).toBe(device.gatt);
  expect(device.gatt.connect).toHaveBeenCalledOnce();
  await expect(ble.acquireOtaSession()).rejects.toThrow(/already active/);
  await expect(ble.getBattery()).rejects.toThrow(/paused/);
  await expect(ble.setPower(20)).rejects.toThrow(/paused/);
  await expect(ble.requestFileTransfer()).rejects.toThrow(/paused/);
  expect(await session.release(true)).toBe(true);
  expect(await session.release(true)).toBe(false);
  expect(ble.isUpdating()).toBe(false);
});

it('drains an outstanding physical ATT write after cancelling its logical GET reply', async () => {
  let finishWrite!: () => void;
  onWrite = () => new Promise<void>(resolve => { finishWrite = resolve; });
  const pending = ble.getBattery().catch(error => error);
  await vi.advanceTimersByTimeAsync(100);
  const acquired = vi.fn(); const lease = ble.acquireOtaSession().then(session => { acquired(); return session; });
  await vi.advanceTimersByTimeAsync(500);
  expect((await pending).message).toContain('update starting');
  expect(acquired).not.toHaveBeenCalled();
  finishWrite(); const session = await lease;
  expect(acquired).toHaveBeenCalledOnce(); expect(writes).toEqual(['GB']);
  await session.release(false);
});

it('keeps ordinary reconnect and timeout recovery paused throughout an OTA reboot', async () => {
  const session = await ble.acquireOtaSession(); device.gatt.disconnect();
  await vi.advanceTimersByTimeAsync(20000);
  expect(connectionStatus).not.toHaveBeenCalled(); expect(device.gatt.connect).toHaveBeenCalledOnce();
  expect(ble.recoverFromUnexpectedLinkTimeout()).toBe(false);
  await session.getServer();
  expect(device.gatt.connect).toHaveBeenCalledTimes(2);
  const released = session.release(true); await vi.advanceTimersByTimeAsync(100); expect(await released).toBe(true);
  expect(ble.isUpdating()).toBe(false);
});

it.each(['S','SB'])('rejects a refused %s even with a successful ATT write', async command => {
  const settled = vi.fn();
  const result = (command === 'S' ? ble.startScan() : ble.startBatch()).then(settled, error => error.message);
  await vi.advanceTimersByTimeAsync(100);
  expect(settled).not.toHaveBeenCalled();
  notify({ cmd:command, status:'err', msg:'lab_only' });
  expect(await result).toContain('lab_only');
  expect(settled).not.toHaveBeenCalled();
});

it('retains pending reads when the trigger stops before the 100 ms delivery timer', async () => {
  const { act, createElement } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { useScanLogic } = await import('../hooks/useScanLogic');
  const root = createRoot(document.createElement('div'));
  let scan!: ReturnType<typeof useScanLogic>;
  function Inventory() {
    scan = useScanLogic(vi.fn());
    return null;
  }
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => window.setTimeout(() => f(0), 16));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => window.clearTimeout(id));
  try {
    act(() => root.render(createElement(Inventory)));
    ble.setCallbacks(data => scan.handleDataReceived(data), vi.fn(), vi.fn());
    const epc = 'E20000000000000000000001';
    act(() => {
      notify({ cmd: 'S', status: 'ok' });
      notify({ cmd: 'live_tags', seq: 0, d: [[epc, -48, 2, 2]] });
      notify({ cmd: 'live_tags', seq: 1, d: [[epc, -49, 3, 5]] });
      notify({ cmd: 'X', status: 'ok' });
      notify({ cmd: 'live_tags', seq: 2, d: [[epc, -51, 1, 6]] });
      vi.advanceTimersByTime(550);
    });
    expect(scan.isScanning).toBe(false);
    expect(scan.stats.totalReads).toBe(5);
    expect(scan.tags).toHaveLength(1);
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});

it('returns the matching early Gen2 reply and does not deliver unrelated notifications as the answer', async () => {
  onWrite = d => { notify({cmd:'GB',level:90}); notify({...d,status:'ok',mixed:1}); };
  const pending = ble.exchange({cmd:'GMIX'});
  await vi.advanceTimersByTimeAsync(120);
  await expect(pending).resolves.toEqual({cmd:'GMIX',status:'ok',mixed:1});
});

it('keeps TID data outside the default Live buffer and rejects a queued fallback after SCN denial', async () => {
  const event = vi.fn();
  ble.setCallbacks(event,vi.fn(),vi.fn(),connectionStatus);
  cmd.value = new DataView(Uint8Array.from([78,72,1,2,0,0,0,0,1,2,0x12,0x34,0xd5,1,0,1,0,0,0]).buffer);
  cmd.dispatchEvent(new Event('characteristicvaluechanged'));
  expect(event).toHaveBeenCalledWith(expect.objectContaining({cmd:'tid_tags'}));
  onWrite = q => notify({cmd:q.cmd,status:'err',code:'charging'});
  const rejected = expect(ble.exchange({cmd:'SCN',mode:'tid',ptr:0,words:1,duration_ms:200})).rejects.toThrow('charging');
  await vi.advanceTimersByTimeAsync(200);
  await rejected;
  expect(writes).not.toContain('S');
});

it.each(['scanning', 'saving'])('resumes %s offline Batch without RF reads until terminal SAVE', async state => {
  firmware = '1.1.0-dev.28-mix.1';
  let phase = state;
  onWrite = ({cmd}) => {
    if (cmd === 'GSSTAT') notify({cmd, state:phase, mode:phase === 'idle' ? 'none' : 'batch', status:'ok'});
    else if (cmd !== 'DI') notify({cmd, status:'ok'});
  };
  const sync = ble.getSettings();
  await vi.advanceTimersByTimeAsync(2500);
  await sync;
  expect(writes).toEqual(['DI','GDN','GSSTAT','GB']);
  notify({cmd:'XB', status:'ok', count:22});
  notify({cmd:'SAVE', mode:'batch', state:'saving'});
  await vi.advanceTimersByTimeAsync(500);
  expect(writes).not.toContain('GP');
  phase = 'idle';
  notify({cmd:'SAVE', mode:'batch', state:'saved', written:22, total:22});
  await vi.advanceTimersByTimeAsync(2500);
  expect(writes).toContain('GP');
  expect(writes.at(-1)).toBe('GF');
  expect(writes).not.toContain('SB');
  expect(writes).not.toContain('XB');
});
