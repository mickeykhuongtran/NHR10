import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DashboardLayout } from '../components/dashboard/DashboardLayout';
import { OperationsTab } from '../components/dashboard/OperationsTab';
import { ScannedTagPicker } from '../components/dashboard/ScannedTagPicker';

vi.mock('react-virtualized-auto-sizer', () => ({ default: ({ children }: any) => children({ height: 300, width: 900 }) }));
vi.mock('../services/bleService', () => ({ bleService: { getSettings: vi.fn() } }));

let root: Root;
let container: HTMLDivElement;
beforeEach(() => { container = document.createElement('div'); document.body.append(container); root = createRoot(container); });
afterEach(() => { act(() => root.unmount()); container.remove(); });
const render = (node: React.ReactNode) => act(() => root.render(node));
const buttons = () => [...container.querySelectorAll('button')];
const button = (label: string) => {
  const found = buttons().find(b => b.textContent?.trim() === label);
  if (!found) throw new Error(`Button not found: ${label}`);
  return found;
};
const click = (label: string) => act(() => button(label).click());
const input = (label: string) => {
  const found = [...container.querySelectorAll('label')].find(l => l.textContent === label);
  return container.querySelector<HTMLInputElement>(`#${CSS.escape(found!.htmlFor)}`)!;
};
const targetPicker = () => container.querySelector<HTMLButtonElement>('[role="combobox"][aria-labelledby$="-label"]')!;
const fill = (element: HTMLInputElement, value: string) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(element, value);
  element.dispatchEvent(new Event('input', { bubbles: true }));
});
const fixture = (): React.ComponentProps<typeof DashboardLayout> => ({
  commandPending: false, settingsActivity: null, onSettingsAction: vi.fn(),
  status: 'disconnected', settings: {
    power: 20, buzzer: true, tagFocus: true, fastTid: false, linkProfile: 53, qValue: 4, session: 1,
    scanParams: { interval: 30, dwell: 2, count: 0 }, version: 'test', temperature: 24,
    batterySnapshot: null, deviceInfo: '', deviceName: '', deviceCanonicalId: '',
  },
  tags: [], logs: [], scanStats: { visibleTags: 0, totalReads: 0, readsPerSecond: 0, uniquePerSecond: 0, averageRssi: null, peakRssi: null },
  scanExclusions: { tags: [], stats: { visibleTags: 0, totalReads: 0, readsPerSecond: 0, uniquePerSecond: 0, averageRssi: null, peakRssi: null }, excludeTag: vi.fn(), restoreTag: vi.fn(), restoreAll: vi.fn(), clear: vi.fn() },
  isScanning: false, scanStartedAt: null, scanStoppedAt: null, removeStaleTags: false, staleRemoveMs: 3000,
  onChangeRemoveStaleTags: vi.fn(), onChangeStaleRemoveMs: vi.fn(), onConnect: vi.fn(), onDisconnect: vi.fn(),
  activeScanType: null, onStartScan: vi.fn(), onStopScan: vi.fn(), onStartBatch: vi.fn(), onStopBatch: vi.fn(), onClearTags: vi.fn(),
  onLocate: vi.fn(), onStopLocate: vi.fn(), targetRssi: null, isLocating: false, locateSignalState: 'idle',
  onWriteEpc: vi.fn(), onWriteData: vi.fn(), writeStatus: 'idle', writeMessage: '',
  onUpdateSettings: vi.fn(), onSaveSetting: vi.fn(), onFetchHistory: vi.fn(), onDownloadJson: vi.fn(), onDownloadCsv: vi.fn(),
  onDownloadTxt: vi.fn(), onShare: vi.fn(), onClearFileData: vi.fn(), historyData: [], isBatchSaving: false,
  batchSaveInfo: { state: 'idle', progress: 0, written: 0, total: 0 }, onDownloadLogs: vi.fn(), onClearLogs: vi.fn(),
  isFileTransferring: false, transferProgress: 0, transferStatus: 'idle', onApplyPreset: vi.fn(), onShowPopup: vi.fn(),
});

it('keeps one connection action in the header and the Batch controls inside the table panel', () => {
  const props = fixture();
  render(<DashboardLayout {...props} status="disconnected" />);
  for (const label of ['Find a tag', 'Write EPC', 'Saved data', 'Diagnostics']) {
    if (label === 'Diagnostics') act(() => button('Advanced').click());
    act(() => buttons().find(b => b.textContent?.includes(label))!.click());
    expect(buttons().filter(b => b.textContent === 'Connect device')).toHaveLength(1);
    expect(container.querySelector('main')?.textContent).not.toMatch(/Connect (your|the) reader|Batch workflow/);
    expect(container.querySelector('[aria-label="Device activity"]')).toBeNull();
  }
  act(() => buttons().find(b => b.textContent?.includes('Saved data'))!.click());
  render(<DashboardLayout {...props} status="error" />);
  expect(button('Try again')).toBeTruthy();
  expect(buttons().some(b => b.textContent === 'Connect device')).toBe(false);
  expect(button('Get saved data').disabled).toBe(true);
  render(<DashboardLayout {...props} status="connected" />);
  expect(button('Get saved data').closest('section')?.textContent).toContain('Batch inventory');
  act(() => button('Get saved data').click());
  expect(props.onFetchHistory).toHaveBeenCalledTimes(1);
});

it('switches theme without replacing the EPC form or changing the connection', () => {
  const props = fixture();
  render(<DashboardLayout {...props} />);
  act(() => buttons().find(b => b.textContent?.includes('Write EPC'))!.click());
  const epc = container.querySelector<HTMLInputElement>('main input')!;
  fill(epc, 'AABB0101');
  const mode = (name: string) => container.querySelector<HTMLButtonElement>('button[aria-label="Switch to ' + name + ' mode"]')!;
  try {
    act(() => mode('dark').click());
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem('nhr.controller.theme')).toBe('dark');
    expect(container.querySelector('main input')).toBe(epc);
    expect(epc.value).toBe('AABB0101');
    act(() => mode('light').click());
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(props.onConnect).not.toHaveBeenCalled();
  } finally {
    delete document.documentElement.dataset.theme;
    localStorage.removeItem('nhr.controller.theme');
  }
});

it('starts with the EPC inventory focused and keeps optional guidance and engineering tools collapsed', () => {
  render(<DashboardLayout {...fixture()} />);
  expect(container.querySelector('h1')?.textContent).toBe('Live EPC inventory');
  expect(container.querySelector('main')?.textContent).not.toContain('Scan tags');
  expect(container.querySelector('[aria-current="page"]')?.textContent).toContain('Scan tags');
  expect(container.querySelector('header')?.textContent).toContain('NHR CONTROLLER');
  expect(container.querySelector('aside')?.textContent).not.toContain('Workspace');
  expect(buttons().filter(b => b.textContent === 'Connect device')).toHaveLength(1);
  const scanOptions = container.querySelector('#scan-options')!;
  expect(scanOptions.compareDocumentPosition(container.querySelector('#tag-results')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(button('Start scan').disabled).toBe(true);
  expect(container.querySelector('#scan-guide')).toBeNull();
  expect(button('Quick guide')).not.toBeNull();
  expect(container.querySelector('[aria-label="Tag results"]')?.textContent).not.toContain('Primary workspace');
  click('Quick guide');
  expect(container.querySelector('#scan-guide')).not.toBeNull();
  click('Hide quick guide');
  expect(container.textContent).not.toContain('Develop');
  expect(buttons().some(b => b.textContent === 'Diagnostics')).toBe(false);
  click('Advanced');
  click('Diagnostics');
  expect(container.querySelector('h1')?.textContent).toBe('Diagnostics');
});

it('shows only current reader firmware and only offers table focus while connected', () => {
  const props = fixture();
  const footer = () => container.querySelector('.workspace-dock')!.lastElementChild!;
  const hasToggle = () => buttons().some(b => b.textContent?.includes('Expand table'));
  for (const status of ['disconnected', 'connecting', 'error', 'updating'] as const) {
    render(<DashboardLayout {...props} status={status} />);
    expect([...footer().children].map(p => p.textContent)).toEqual(['Nextwaves Scanner', 'Firmware: N/A']);
    expect(hasToggle()).toBe(false);
  }
  render(<DashboardLayout {...props} status="connected" />);
  expect(footer().textContent).toContain('Firmware: test');
  expect(hasToggle()).toBe(true);
  render(<DashboardLayout {...props} status="connected" settings={{ ...props.settings, version: ' ' }} />);
  expect(footer().textContent).toContain('Firmware: N/A');
});

it('expands and restores the same live inventory without issuing scan commands', () => {
  const props = fixture();
  props.status = 'connected';
  props.isScanning = true;
  props.activeScanType = 'interactive';
  props.tags = [{ epc: 'AABB0101', timestamp: 100, count: 9, rssi: -52 }];
  render(<DashboardLayout {...props} />);
  const results = container.querySelector('#tag-results');
  const options = container.querySelector<HTMLElement>('[aria-label="Optional scan settings"]')!;
  const focused = () => Boolean(container.querySelector('[data-table-focus]'));
  expect(options.hidden).toBe(true);
  click('Scan options');
  expect(options.hidden).toBe(false);
  click('Expand table');
  expect(focused()).toBe(true);
  expect(button('Exit focus').getAttribute('aria-pressed')).toBe('true');
  expect(button('Stop scan').disabled).toBe(false);
  expect(options.hidden).toBe(true);
  expect(results?.textContent).toContain('AABB0101');
  act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
  expect(focused()).toBe(false);
  expect(options.hidden).toBe(false);
  click('Expand table');
  click('Exit focus');
  expect(container.querySelector('#tag-results')).toBe(results);
  expect(props.onStartScan).not.toHaveBeenCalled();
  expect(props.onStopScan).not.toHaveBeenCalled();
  expect(props.onClearTags).not.toHaveBeenCalled();
  expect(props.onStartBatch).not.toHaveBeenCalled();
});

it('restores navigation after disconnect, changed device or Find tag from the expanded table', () => {
  const props = fixture();
  props.status = 'connected';
  props.settings.deviceCanonicalId = 'reader-one';
  props.tags = [{ epc: 'AABB0102', timestamp: 100, count: 3, rssi: -51 }];
  render(<DashboardLayout {...props} />);
  click('Expand table');
  render(<DashboardLayout {...props} status="disconnected" />);
  expect(container.querySelector('[data-table-focus]')).toBeNull();
  expect(container.querySelector('.workspace-dock')?.textContent).toContain('Firmware: N/A');
  render(<DashboardLayout {...props} />);
  click('Expand table');
  render(<DashboardLayout {...props} settings={{ ...props.settings, deviceCanonicalId: 'reader-two' }} />);
  expect(container.querySelector('[data-table-focus]')).toBeNull();
  click('Expand table');
  click('Find tag');
  expect(container.querySelector('[data-table-focus]')).toBeNull();
  expect(input('Target EPC').value).toBe('AABB0102');
});

it('keeps stop and save available for an active Batch in focus mode', async () => {
  const props = fixture();
  render(<DashboardLayout {...props} status="connected" isScanning activeScanType="batch" />);
  click('Expand table');
  await act(async () => button('Stop & save batch').click());
  expect(props.onStopBatch).toHaveBeenCalledOnce();
  expect(props.onStopScan).not.toHaveBeenCalled();
});

it('carries a scanned EPC directly into the find workflow', async () => {
  const props = fixture(); props.status = 'connected';
  props.tags = [{ epc: 'E20000112233445566778899', timestamp: 100, count: 4, rssi: -67 }];
  render(<DashboardLayout {...props} />);
  click('Find tag');
  expect(input('Target EPC').value).toBe(props.tags[0].epc);
  await act(async () => button('Start finding').click());
  expect(props.onLocate).toHaveBeenCalledWith(props.tags[0].epc);
});

it('keeps a stop action available across tabs and blocks conflicting commands', () => {
  const props = fixture(); props.status = 'connected'; props.isScanning = true; props.activeScanType = 'interactive';
  render(<DashboardLayout {...props} />);
  act(() => buttons().find(b => b.textContent?.includes('Find a tag'))!.click());
  fill(input('Target EPC'), 'E20000112233445566778899');
  expect(button('Start finding').disabled).toBe(true);
  click('Stop scan'); expect(props.onStopScan).toHaveBeenCalledOnce();
  click('Advanced'); click('Device settings');
  expect(container.querySelector('fieldset')?.disabled).toBe(true);
});

it('requires valid EPC data and explicit confirmation before writing', () => {
  const props = { isConnected: true, isBusy: false, tags: [], onWriteEpc: vi.fn(), onWriteData: vi.fn(), writeStatus: 'idle' as const };
  render(<OperationsTab {...props} />);
  fill(input('New EPC (hexadecimal)'), 'ZZZZ');
  expect(button('Review & write EPC').disabled).toBe(true);
  fill(input('New EPC (hexadecimal)'), 'E20000112233445566778899');
  click('Review & write EPC');
  expect(container.querySelector('dialog')?.open).toBe(true);
  expect(props.onWriteEpc).not.toHaveBeenCalled();
  click('Confirm write');
  expect(props.onWriteEpc).toHaveBeenCalledWith('', 'E20000112233445566778899', undefined);
});

it('filters retained diagnostic logs without changing the exported report', () => {
  const props = fixture(); props.logs = [{ type: 'rx', timestamp: 1, message: 'Battery sample' }, { type: 'error', timestamp: 2, message: 'TX failed' }];
  render(<DashboardLayout {...props} />); click('Advanced'); click('Diagnostics');
  const filter = container.querySelector<HTMLSelectElement>('[aria-label="Filter log events"]')!;
  act(() => { filter.value = 'error'; filter.dispatchEvent(new Event('change', { bubbles: true })); });
  const logView = container.querySelector('[aria-label="Device communication events"]');
  expect(logView?.textContent).toContain('TX failed'); expect(logView?.textContent).not.toContain('Battery sample');
  click('Export service report'); expect(props.onDownloadLogs).toHaveBeenCalledOnce();
});

it('prevents a download while the reader is saving a batch', () => {
  const props = fixture(); props.status = 'connected'; props.isBatchSaving = true;
  render(<DashboardLayout {...props} />);
  act(() => buttons().find(b => b.textContent?.includes('Saved data'))!.click());
  expect(button('Get saved data').disabled).toBe(true);
  expect(props.onFetchHistory).not.toHaveBeenCalled();
});

it('keeps the same status container and scan content while a device command is pending', () => {
  const props = fixture(); props.status = 'connected'; render(<DashboardLayout {...props} />);
  const activity = container.querySelector('[aria-label="Device activity"]');
  const controls = container.querySelector('[aria-label="Scan controls"]');
  const children = controls!.childElementCount;
  render(<DashboardLayout {...props} commandPending />);
  expect(container.querySelector('[aria-label="Device activity"]')).toBe(activity);
  expect(activity?.textContent).toContain('Waiting for device command');
  expect(controls!.childElementCount).toBe(children);
  expect(button('Start scan').disabled).toBe(true);
  expect(container.textContent).not.toContain('Finish the active operation');
  render(<DashboardLayout {...props} />); expect(button('Start scan').disabled).toBe(false);
});
it('shows lost state without a dBm reading or a nonzero meter, then recovers', () => {
  const props = fixture(); props.status = 'connected'; props.isLocating = true;
  render(<DashboardLayout {...props} locateSignalState="lost" />);
  act(() => buttons().find(b => b.textContent?.includes('Find a tag'))!.click());
  expect(container.querySelector('main')?.textContent).toContain('Tag lost');
  expect(container.querySelector('main')?.textContent).not.toContain('dBm');
  expect(container.querySelector('[role="meter"]')?.getAttribute('aria-valuenow')).toBe('0');
  render(<DashboardLayout {...props} locateSignalState="detected" targetRssi={-63} />);
  expect(container.querySelector('main')?.textContent).toContain('Tag detected');
  expect(container.querySelector('main')?.textContent).toContain('-63dBm');
});
it('uses a selected scanned EPC as the actual write target and requires review', () => {
  const props = fixture(); props.status = 'connected';
  props.tags = [{ epc: 'E20000112233445566778899', timestamp: 100, count: 4, rssi: -67 }, { epc: 'AABB1122', timestamp: 101, count: 1, rssi: -70 }];
  render(<DashboardLayout {...props} />);
  act(() => buttons().find(b => b.textContent?.includes('Write EPC'))!.click());
  const advanced = [...container.querySelectorAll('details')].find(d => d.querySelector('summary')?.textContent?.includes('Advanced memory write'))!;
  act(() => { advanced.open = true; });
  const picker = targetPicker();
  act(() => picker.click());
  expect(container.querySelectorAll('[role="option"]')).toHaveLength(2);
  act(() => container.querySelectorAll<HTMLElement>('[role="option"]')[0].click());
  expect(container.querySelector('[role="listbox"]')).toBeNull();
  expect(picker.textContent).toContain(props.tags[0].epc);
  const newEpcLabel = [...advanced.querySelectorAll('label')].find(l => l.textContent === 'New EPC (hexadecimal)')!;
  fill(container.querySelector<HTMLInputElement>(`#${CSS.escape(newEpcLabel.htmlFor)}`)!, 'E20099887766554433221100');
  click('Review memory write'); expect(props.onWriteEpc).not.toHaveBeenCalled();
  expect(container.querySelector('dialog')?.textContent).toContain(props.tags[0].epc);
  click('Confirm write');
  expect(props.onWriteEpc).toHaveBeenCalledWith(props.tags[0].epc, 'E20099887766554433221100', undefined);
  const notice = { type: 'info' as const, timestamp: 1000, message: 'The reader confirmed the write.', notice: { id: 'write-1', title: 'Write confirmed' } };
  render(<DashboardLayout {...props} writeStatus="success" writeMessage="Old inline message" logs={[notice]} />);
  expect(container.querySelector('main')?.textContent).not.toContain('Old inline message');
  expect(container.querySelector('.notification')?.textContent).toContain('Write confirmed');
});
it('allows target EPC selection only from scan results', () => {
  const props = { isConnected: true, isBusy: false, tags: [], onWriteEpc: vi.fn(), onWriteData: vi.fn(), writeStatus: 'idle' as const };
  render(<OperationsTab {...props} />);
  expect(targetPicker().disabled).toBe(true);
  expect(targetPicker().textContent).toContain('No scanned EPC available');
  const tags = Array.from({ length: 125 }, (_, index) => ({ epc: index.toString(16).padStart(8, '0').toUpperCase(), timestamp: 100, count: 1 }));
  render(<OperationsTab {...props} tags={tags} />);
  act(() => targetPicker().click());
  expect([...container.querySelectorAll('[role="option"]')].map(option => option.textContent)).toEqual(tags.map(tag => tag.epc));
  render(<OperationsTab {...props} />);
  expect(targetPicker().disabled).toBe(true);
  expect(container.querySelector('[role="listbox"]')).toBeNull();
  expect(targetPicker().textContent).toContain('No scanned EPC available');
});

it('supports keyboard selection, dismissal and write locking in the inline EPC picker', () => {
  const tags = [{ epc: 'AABB1122', timestamp: 100, count: 1 }, { epc: 'CCDD3344', timestamp: 101, count: 2 }];
  const props = { tags, selectedEpc: '', onSelect: vi.fn() };
  render(<ScannedTagPicker {...props} />);
  const target = targetPicker();
  const key = (key: string) => act(() => target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })));
  target.focus(); key('ArrowDown'); key('ArrowDown');
  expect(document.getElementById(target.getAttribute('aria-activedescendant')!)?.textContent).toBe('CCDD3344');
  key('Enter'); expect(props.onSelect).toHaveBeenCalledWith('CCDD3344');
  expect(container.querySelector('[role="listbox"]')).toBeNull();
  expect(document.activeElement).toBe(target);
  key('ArrowDown'); key('Escape'); expect(target.getAttribute('aria-expanded')).toBe('false');
  key('ArrowDown'); act(() => target.blur()); expect(container.querySelector('[role="listbox"]')).toBeNull();
  key('ArrowDown'); render(<ScannedTagPicker {...props} disabled />);
  expect(target.disabled).toBe(true); expect(container.querySelector('[role="listbox"]')).toBeNull();
});

it('explains every RF preset before applying one and retains its command mapping', async () => {
  const props = fixture(); props.status = 'connected'; render(<DashboardLayout {...props} />);
  const profiles = ['Standard', 'Quick', 'Deep'];
  for (const label of profiles) {
    const choice = container.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;
    expect(document.getElementById(choice.getAttribute('aria-describedby')!)?.textContent?.length).toBeGreaterThan(30);
    expect(choice.getAttribute('aria-pressed')).toBe(String(label === 'Standard'));
  }
  const quick = container.querySelector<HTMLButtonElement>('[aria-label="Quick"]')!;
  await act(async () => quick.click());
  expect(props.onApplyPreset).toHaveBeenCalledWith('quick');
  // A click alone must not be shown as a confirmed change.
  expect(quick.getAttribute('aria-pressed')).toBe('false');
  render(<DashboardLayout {...props} settings={{...props.settings,linkProfile:11, qValue:2, session:0, tagFocus:false}}/>);
  expect(quick.getAttribute('aria-pressed')).toBe('true');
  expect(quick.textContent).toContain('Quick · 11');
  expect(quick.textContent).toContain('BLF 640 kHz · FM0 · Tari 7.5 µs');
  expect(quick.textContent).toContain('Q2 · S0 · Tag Focus off');
});

it('sends the chosen target, memory bank, pointer and password for advanced data writes', () => {
  const tag = { epc: 'E20000112233445566778899', timestamp: 100, count: 4 };
  const props = { isConnected: true, isBusy: false, tags: [tag], onWriteEpc: vi.fn(), onWriteData: vi.fn(), writeStatus: 'idle' as const };
  render(<OperationsTab {...props} />);
  act(() => targetPicker().click());
  act(() => container.querySelector<HTMLElement>('[role="option"]')!.click());
  const bank = container.querySelector<HTMLSelectElement>('#memory-bank')!;
  act(() => { bank.value = '3'; bank.dispatchEvent(new Event('change', { bubbles: true })); });
  fill(input('Word pointer'), '4'); fill(input('Access password (optional)'), '11223344'); fill(input('Data (hexadecimal words)'), 'AABBCCDD');
  click('Review memory write'); click('Confirm write');
  expect(props.onWriteData).toHaveBeenCalledWith(tag.epc, 3, 4, 'AABBCCDD', '11223344');
  expect(props.onWriteEpc).not.toHaveBeenCalled();
});

it('preserves settings button identity, focus, drafts and layout during telemetry and pending operations', () => {
  const props = fixture(); props.status = 'connected';
  render(<DashboardLayout {...props} />); click('Advanced'); click('Device settings');
  const profileCard = container.querySelector('[aria-label="RF Link Profile"]')!;
  const read = [...profileCard.querySelectorAll('button')].find(b => b.textContent === 'Read')!;
  const q = container.querySelector<HTMLSelectElement>('#setting-q')!;
  act(() => { q.value = '2'; q.dispatchEvent(new Event('change', { bubbles: true })); });
  read.focus(); act(() => read.click());
  expect(props.onSettingsAction).toHaveBeenCalledWith({ id: 'profile', mode: 'read' });
  const pending = { id: 'profile' as const, mode: 'read' as const, phase: 'Reading' as const, title: 'RF link profile' };
  render(<DashboardLayout {...props} settingsActivity={pending} logs={[{ type: 'rx', timestamp: 1, message: 'GB sample' }]} />);
  expect(container.querySelector('[aria-label="RF Link Profile"]')).toBe(profileCard);
  expect(profileCard.querySelector('button')).toBe(read); expect(document.activeElement).toBe(read);
  expect(q.value).toBe('2'); expect(container.querySelector<HTMLFieldSetElement>('[aria-label="Device configuration"]')?.disabled).toBe(false);
  act(() => read.click()); expect(props.onSettingsAction).toHaveBeenCalledOnce();
  render(<DashboardLayout {...props} />);
  expect(profileCard.querySelector('button')).toBe(read); expect(document.activeElement).toBe(read);
  expect(q.value).toBe('2');
});

it('shows A01 mode, the US power limit and an unknown legacy profile without guessing', () => {
  const p=fixture(); p.status='connected';
  p.settings={...p.settings,version:'nhr10-c-fct.a01.v02',fccMode:'LAB',power:24,linkProfile:0};
  render(<DashboardLayout {...p} />);
  expect(button('Start scan').disabled).toBe(true);
  expect(container.textContent).toContain('FCC LAB');
  p.settings={...p.settings,fccMode:'NORMAL'};
  render(<DashboardLayout {...p} />);
  expect(button('Start scan').disabled).toBe(false);
  click('Advanced'); click('Device settings');
  expect(container.querySelector<HTMLSelectElement>('#setting-profile')?.value).toBe('0');
  expect(container.querySelector<HTMLButtonElement>('[aria-label="Increase RF power"]')?.disabled).toBe(true);
  expect(container.textContent).toContain('Check the 16-bit');
});


const changeSelect = (select: HTMLSelectElement, value: string) => act(() => {
  select.value = value;
  select.dispatchEvent(new Event('change', {bubbles: true}));
});
const modeSelector = () => container.querySelector<HTMLSelectElement>('[aria-label="Scan mode"]')!;
function withReader() {
  const props = fixture();
  props.status = 'connected';
  props.settings.version = '1.1.0-dev.28-mix.1';
  const gen2: NonNullable<typeof props.gen2> = {
    caps: {tid:1, scn:1, mixed:1, rd:1, goal:1, gsstat:1}, stage:'idle', noticeFor:'reader',
    results:{}, clearResult:vi.fn(), error:'', info:'', memory:null, snapshot:{},
    start:vi.fn(), stop:vi.fn(), busy:vi.fn(), receive:vi.fn(), read:vi.fn(), inspect:vi.fn(), refresh:vi.fn(),
  };
  return {...props, gen2};
}

it('lists Format 1 IDs with the matching EX10 values in both selectors and keeps writes explicit', () => {
  const props = withReader();
  render(<DashboardLayout {...props}/>);
  click('Advanced'); click('Device settings');
  const select = container.querySelector<HTMLSelectElement>('#setting-profile')!;
  const combined = container.querySelector<HTMLSelectElement>('#combined-profile')!;
  const card = container.querySelector('[aria-label="RF Link Profile"]')!;
  const table = [
    [1,640,'Miller 2',7.5], [3,320,'Miller 2',20], [5,320,'Miller 4',20], [7,250,'Miller 4',20],
    [11,640,'FM0',7.5], [12,320,'Miller 2',15], [13,160,'Miller 8',20], [15,640,'Miller 4',7.5],
    [50,640,'FM0',6.25], [51,640,'Miller 2',6.25], [52,426,'FM0',15], [53,640,'Miller 4',7.5],
  ];
  expect(Array.from(select.options,o => Number(o.value))).toEqual(table.map(row => row[0]));
  for (const [id,blf,encoding,tari] of table) {
    changeSelect(select, String(id));
    expect(combined.value).toBe(String(id));
    expect([...card.querySelectorAll('dd')].map(d=>d.textContent)).toEqual([blf+' kHz',encoding,tari+' µs']);
    expect(select.selectedOptions[0].textContent).toContain('BLF ' + blf + ' kHz · ' + encoding + ' · Tari ' + tari + ' µs');
  }
  changeSelect(combined,'15');
  expect(select.value).toBe('15');
  expect(props.onSettingsAction).not.toHaveBeenCalled();
  act(() => Array.from(card.querySelectorAll('button')).find(b=>b.textContent==='Apply')!.click());
  expect(props.onSettingsAction).toHaveBeenCalledWith({id:'profile',mode:'apply',value:15});
});

it('never aliases unknown, zero or extended IDs to Standard or another six-bit profile', () => {
  const props = withReader();
  render(<DashboardLayout {...props}/>);
  click('Advanced'); click('Device settings');
  for (const linkProfile of [0,63,102,4124]) {
    render(<DashboardLayout {...props} settings={{...props.settings,linkProfile}}/>);
    const card = container.querySelector('[aria-label="RF Link Profile"]')!;
    expect(card.querySelector('select')?.value).toBe(String(linkProfile));
    expect(card.querySelector('dl')).toBeNull();
    expect(Array.from(card.querySelectorAll('button')).find(b=>b.textContent==='Apply')!.disabled).toBe(true);
  }
});

it('enables only confirmed inventories, keeps Batch on EPC and returns to EPC on disconnect', () => {
  const props = withReader();
  const available = () => Array.from(modeSelector().options).filter(o=>!o.disabled).map(o=>o.value);
  render(<DashboardLayout {...props} gen2={{...props.gen2,caps:{}}}/>);
  expect(available()).toEqual(['epc']);
  expect(button('Scan to device').disabled).toBe(false);
  render(<DashboardLayout {...props} gen2={{...props.gen2,caps:{tid:1}}}/>);
  expect(available()).toEqual(['epc','tid']);
  render(<DashboardLayout {...props}/>);
  expect(available()).toEqual(['epc','paired','tid','user']);
  changeSelect(modeSelector(),'user');
  expect(buttons().some(b=>b.textContent==='Scan to device')).toBe(false);
  expect(props.gen2.start).not.toHaveBeenCalled();
  render(<DashboardLayout {...props} status="disconnected"/>);
  expect(modeSelector().value).toBe('epc');
  expect(modeSelector().disabled).toBe(true);
});

it('routes timed scans and their independent settings through Gen2, including Stop in focus mode', async () => {
  const props = withReader();
  render(<DashboardLayout {...props}/>);
  changeSelect(modeSelector(),'paired');
  click('Scan options');
  const fields = () => container.querySelectorAll<HTMLInputElement>('.timed-options input');
  fill(fields()[0],'4'); fill(fields()[1],'3'); fill(fields()[2],'1500');
  for (const [key,mode,mem,ptr,words,duration_ms] of [
    ['user','mixed',3,0,1,5000], ['tid','tid',2,0,6,5000], ['paired','mixed',2,4,3,1500],
  ] as const) {
    changeSelect(modeSelector(),key);
    await act(async () => button('Start scan').click());
    expect(props.gen2.start).toHaveBeenLastCalledWith({mode,mem,ptr,words,duration_ms});
  }
  expect(props.onStartScan).not.toHaveBeenCalled();
  expect(props.onStartBatch).not.toHaveBeenCalled();
  render(<DashboardLayout {...props} commandPending gen2={{...props.gen2,stage:'scanning'}}/>);
  expect(modeSelector().disabled).toBe(true);
  expect(button('Scan options').getAttribute('aria-expanded')).toBe('false');
  click('Expand table');
  expect(buttons().filter(b=>b.textContent==='Stop scan')).toHaveLength(1);
  click('Stop scan');
  expect(props.gen2.stop).toHaveBeenCalledOnce();
  expect(props.onStopScan).not.toHaveBeenCalled();
});

it('keeps duplicate EPCs with distinct TIDs, hides EPC actions on TID and isolates plain EPC results', () => {
  const props = withReader();
  const row = { epc:'AABB0101', value:'ABCD', signal:-55, delta:1, total:3 };
  const run = { gaps:2, restarts:1, startedAt:1000, stoppedAt:2000 };
  const spec = { mem:2, ptr:0, words:1, duration_ms:1000 } as const;
  props.gen2.results = {
    paired:{...run,spec:{...spec,mode:'mixed'},rows:[row,{...row,value:'BEEF'}]},
    tid:{...run,spec:{...spec,mode:'tid'},rows:[{...row,epc:''}]},
  };
  props.tags=[{epc:'44332211',timestamp:1,count:2}];
  render(<DashboardLayout {...props}/>);
  const text = () => container.querySelector('#tag-results')!.textContent;
  changeSelect(modeSelector(),'paired');
  expect(text()?.match(/AABB0101/g)).toHaveLength(2);
  expect(text()).toContain('ABCD');
  expect(text()).toContain('BEEF');
  expect(text()).toContain('Some frames may be missing');
  expect(text()).not.toContain('44332211');
  click('Clear results');
  expect(props.gen2.clearResult).toHaveBeenCalledWith('paired');
  expect(props.onClearTags).not.toHaveBeenCalled();
  changeSelect(modeSelector(),'tid');
  expect(text()).not.toContain('Find tag');
  expect(text()).not.toContain('AABB0101');
  changeSelect(modeSelector(),'epc');
  expect(text()).toContain('44332211');
  expect(text()).not.toContain('BEEF');
});


it('shows EPC stop controls for a reader-triggered Live scan or recovered Batch while viewing TIDs', async () => {
  const props = withReader();
  for (const type of ['interactive','batch'] as const) {
    render(<DashboardLayout {...props}/>);
    changeSelect(modeSelector(), 'tid');
    render(<DashboardLayout {...props} isScanning activeScanType={type}/>);
    expect(modeSelector().value).toBe('epc');
    expect(modeSelector().disabled).toBe(true);
    await act(async () => button(type === 'batch' ? 'Stop & save batch' : 'Stop scan').click());
    expect(props.gen2.stop).not.toHaveBeenCalled();
    render(<DashboardLayout {...props}/>);
    expect(modeSelector().value).toBe('epc');
  }
  expect(props.onStopScan).toHaveBeenCalledOnce();
  expect(props.onStopBatch).toHaveBeenCalledOnce();
});

it('opens the in-app guide without losing the active scan and keeps stop within reach',async ()=>{
  const props=fixture();
  props.status='connected';
  props.activeScanType='interactive';
  props.isScanning=true;
  props.tags=[{epc:'AABB1122',timestamp:100,count:8,rssi:-50}];
  render(<DashboardLayout {...props}/>);
  const table=container.querySelector('#tag-results');
  await act(async () => { button('Integration guide').click(); await import('../components/guide/IntegrationGuide'); });
  expect(location.pathname).toBe('/integration-manual');
  expect(container.querySelector('.integration-guide')).not.toBeNull();
  expect(container.querySelector('a[target="_blank"],iframe')).toBeNull();
  expect(props.onStopScan).not.toHaveBeenCalled();
  expect(props.onDisconnect).not.toHaveBeenCalled();
  const stop=container.querySelector<HTMLButtonElement>('[aria-label="Device activity"] button')!;
  expect(stop.disabled).toBe(false);
  act(()=>stop.click());
  expect(props.onStopScan).toHaveBeenCalledOnce();
  click('Back to controller');
  expect(location.pathname).toBe('/');
  expect(container.querySelector('#tag-results')).toBe(table);
  expect(table?.textContent).toContain('AABB1122');
});

it('opens the Guide through More, handles browser navigation', async ()=>{
  const props=fixture();
  render(<DashboardLayout {...props}/>);
  click('More');
  await act(async () => { container.querySelector<HTMLButtonElement>('#mobile-tools button:last-child')!.click(); await import('../components/guide/IntegrationGuide'); });
  expect(container.querySelector('#mobile-tools')).toBeNull();
  expect(container.querySelector('.integration-guide')).not.toBeNull();
  act(()=>{ window.history.replaceState(null,'','/'); window.dispatchEvent(new PopStateEvent('popstate')); });
  expect(container.querySelector('.integration-guide')).toBeNull();
  expect(container.querySelector('h1')?.textContent).toBe('Live EPC inventory');
});

it('keeps navigation locked to the updater while a firmware transfer is active', async () => {
  const props = fixture();
  const { initialUpdateState } = await import('../services/firmwareUpdateService');
  props.firmware = { state:{...initialUpdateState,active:true,stage:'transferring'}, pkg:null } as typeof props.firmware;
  window.history.replaceState(null,'','/integration-manual#SCN');
  render(<DashboardLayout {...props}/>);
  expect(button('Integration guide').disabled).toBe(true);
  expect(location.pathname).toBe('/');
  expect(container.querySelector('.integration-guide')).toBeNull();
  expect(container.querySelector('h1')?.textContent).toMatch(/upgrade firmware/i);
});
