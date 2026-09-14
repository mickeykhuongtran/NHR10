import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ConnectionStatus } from '../types';

let ble: typeof import('../services/bleService').bleService;
let cmd: EventTarget & { value?: DataView; writeValueWithResponse: ReturnType<typeof vi.fn> };
let device: EventTarget & { name: string; id: string; gatt: any };
let connectionStatus: ReturnType<typeof vi.fn<(status: ConnectionStatus, reason?: string) => void>>;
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
  writes = [];
  onWrite = () => undefined;
  cmd = Object.assign(new EventTarget(), {
    properties: { write: true, notify: true },
    startNotifications: vi.fn(async () => cmd),
    writeValueWithResponse: vi.fn(async (bytes: Uint8Array) => {
      const data = JSON.parse(new TextDecoder().decode(bytes));
      writes.push(data.cmd);
      if (data.cmd === 'DI') {
        notify({ cmd: 'DI', val: 'NHR-10', id: 'NHR10-28848586593C', display_id: '86593C', fw: '1.1.0-dev.14', hw: 'REV-C' });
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

it('retains write-only semantics for scan and setter commands', async () => {
  const start = ble.startScan();
  await vi.advanceTimersByTimeAsync(100);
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
