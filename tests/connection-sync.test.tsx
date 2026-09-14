import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useRFIDConnection } from '../hooks/useRFIDConnection';

const ble = vi.hoisted(() => ({
  connect: vi.fn(), disconnect: vi.fn(), getSettings: vi.fn(),
  getDeviceIdentity: vi.fn(), getDeviceName: vi.fn(),
  getBattery: vi.fn(), getTemperature: vi.fn(), isIntentionalUnpairPending: vi.fn(),
}));
vi.mock('../services/bleService', () => ({ bleService: ble }));

let connection: ReturnType<typeof useRFIDConnection>;
let root: ReturnType<typeof createRoot>;
let finishSync: () => void;
let failSync: (reason: Error) => void;
beforeEach(() => {
  vi.useFakeTimers(); vi.clearAllMocks();
  ble.connect.mockResolvedValue(undefined);
  ble.getBattery.mockResolvedValue(undefined);
  ble.getTemperature.mockResolvedValue(undefined);
  ble.getDeviceName.mockReturnValue('NHR10-86593C');
  ble.getDeviceIdentity.mockReturnValue({ firmware: '1.1.0-dev.14', displayId: '86593C', canonicalId: 'NHR10-28848586593C' });
  ble.isIntentionalUnpairPending.mockReturnValue(false);
  ble.getSettings.mockImplementation(() => new Promise<void>((resolve, reject) => { finishSync = resolve; failSync = reject; }));
  function Harness() { connection = useRFIDConnection(); return null; }
  root = createRoot(document.createElement('div'));
  act(() => root.render(<Harness />));
});
afterEach(() => { act(() => root.unmount()); vi.useRealTimers(); });

it('keeps controls and polling paused until the initial settings replies finish', async () => {
  let connecting!: Promise<void>;
  await act(async () => { connecting = connection.connect(); await Promise.resolve(); });
  expect(connection.status).toBe('connecting');
  act(() => connection.handleDataReceived({ cmd: 'GB', voltage: 7900, state: 'NORMAL' }));
  expect(connection.status).toBe('connecting');
  await act(async () => { await vi.advanceTimersByTimeAsync(6000); });
  expect(ble.getBattery).not.toHaveBeenCalled();
  expect(ble.getTemperature).not.toHaveBeenCalled();
  await act(async () => { finishSync(); await connecting; });
  expect(connection.status).toBe('connected');
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
  expect(ble.getBattery).toHaveBeenCalledOnce();
  expect(ble.getTemperature).toHaveBeenCalledOnce();
});

it('also waits for resynchronization after automatic reconnect', async () => {
  act(() => connection.handleConnectionStatusChange('connected'));
  expect(connection.status).toBe('connecting');
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
  expect(ble.getBattery).not.toHaveBeenCalled();
  await act(async () => { finishSync(); await Promise.resolve(); });
  expect(connection.status).toBe('connected');
});

it('does not revive an initial connection after the user disconnects during sync', async () => {
  let connecting!: Promise<void>;
  await act(async () => { connecting = connection.connect(); await Promise.resolve(); });
  act(() => connection.disconnect());
  await act(async () => { finishSync(); await connecting; });
  expect(connection.status).toBe('disconnected');
  expect(connection.settings.version).toBe('');
});

it('does not revive a reconnect whose GATT session closed during sync', async () => {
  act(() => connection.handleConnectionStatusChange('connected'));
  act(() => connection.handleConnectionStatusChange('disconnected', 'BLE link lost'));
  await act(async () => { finishSync(); await Promise.resolve(); });
  expect(connection.status).toBe('disconnected');
});

it('reports failed startup synchronization instead of exposing ready controls', async () => {
  let connecting!: Promise<void>;
  await act(async () => { connecting = connection.connect(); await Promise.resolve(); });
  await act(async () => { failSync(new Error('GLP timed out')); await connecting; });
  expect(connection.status).toBe('error');
  expect(ble.disconnect).toHaveBeenCalledOnce();
});

it('lets a device unpair ACK finish when it interrupts reconnect synchronization', async () => {
  act(() => connection.handleConnectionStatusChange('connected'));
  ble.isIntentionalUnpairPending.mockReturnValue(true);
  await act(async () => { failSync(new Error('Device unpair requested')); await Promise.resolve(); });
  expect(ble.disconnect).not.toHaveBeenCalled();
  act(() => connection.handleConnectionStatusChange('disconnected'));
  expect(connection.status).toBe('disconnected');
});

it('pauses real poll timers and the activity watchdog through OTA, then resumes after one fresh sync', async () => {
  let connecting!: Promise<void>;
  await act(async () => { connecting = connection.connect(); await Promise.resolve(); });
  await act(async () => { finishSync(); await connecting; });
  act(() => connection.beginFirmwareUpdate());
  expect(connection.status).toBe('updating');
  act(() => connection.handleConnectionStatusChange('disconnected', 'expected reboot'));
  await act(async () => { await vi.advanceTimersByTimeAsync(180000); });
  expect(ble.getBattery).not.toHaveBeenCalled(); expect(ble.getTemperature).not.toHaveBeenCalled(); expect(ble.disconnect).not.toHaveBeenCalled();
  expect(connection.status).toBe('updating');
  act(() => connection.endFirmwareUpdate(true));
  expect(connection.status).toBe('connecting');
  expect(ble.getSettings).toHaveBeenCalledTimes(2);
  await act(async () => { finishSync(); await Promise.resolve(); });
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
  expect(ble.getBattery).toHaveBeenCalledOnce(); expect(ble.getTemperature).toHaveBeenCalledOnce();
});
