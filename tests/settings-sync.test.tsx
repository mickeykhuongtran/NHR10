import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { useRFIDConnection } from '../hooks/useRFIDConnection';

vi.mock('../services/bleService', () => ({ bleService: { getDeviceName: () => 'NHR10-86593C' } }));
it('does not turn Tag Focus off on a status-only ACK, missing value or device error', () => {
  let connection!: ReturnType<typeof useRFIDConnection>;
  function Harness() { connection = useRFIDConnection(); return null; }
  const root = createRoot(document.createElement('div'));
  act(() => root.render(<Harness />));
  try {
    act(() => connection.handleDataReceived({ cmd: 'GTF', val: 1 }));
    const revision = connection.settings.syncRevision?.tagFocus;
    for (const data of [{ cmd: 'TF', status: 'ok' }, { cmd: 'GTF', status: 'err', val: 0 }, { cmd: 'GTF', val: 'bad' }]) {
      act(() => connection.handleDataReceived(data));
      expect(connection.settings.tagFocus).toBe(true); expect(connection.settings.syncRevision?.tagFocus).toBe(revision);
    }
    act(() => connection.handleDataReceived({ cmd: 'GTF', val: 0 })); expect(connection.settings.tagFocus).toBe(false);
  } finally { act(() => root.unmount()); }
});

it('keeps the ESP firmware from DI separate from RFID module GRI.ver', () => {
  let connection!: ReturnType<typeof useRFIDConnection>;
  function Harness() { connection = useRFIDConnection(); return null; }
  const root = createRoot(document.createElement('div'));
  act(() => root.render(<Harness />));
  try {
    expect(connection.settings.version).toBe('');
    act(() => connection.handleDataReceived({ cmd: 'DI', val: 'NHR-10', id: 'NHR10-28848586593C', fw: '1.1.0-dev.14' }));
    act(() => connection.handleDataReceived({ cmd: 'GRI', ver: '2.8', power: 23 }));
    expect(connection.settings.version).toBe('1.1.0-dev.14');
    expect(connection.settings.moduleVersion).toBe('2.8');
    expect(connection.settings.power).toBe(23);
    act(() => connection.handleDataReceived({ cmd: 'DI', val: 'NHR-10', id: 'NHR10-28848586593C' }));
    expect(connection.settings.version).toBe('1.1.0-dev.14');
    act(() => connection.handleConnectionStatusChange('disconnected'));
    expect(connection.settings.version).toBe('');
    expect(connection.settings.moduleVersion).toBe('');
  } finally { act(() => root.unmount()); }
});
