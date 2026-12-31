import { canInventory, scanModes, scenario, type ScanMode, type TimedMode, type SessionOptions, type Wire } from '../../utils/gen2';
import type { Gen2Controller } from '../../hooks/useGen2';
import { defaultFields, TimedInventory, TimedOptions, type TimedFields } from './TimedInventory';
import { presets, profileDetails, type Preset } from '../../utils/rfProfiles';
import type { Settings } from '../../types';
import { ScenarioOptions } from './Gen2Tab';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, CircleHelp, Copy, Maximize2, Minimize2, Play, Radio, SlidersHorizontal, Square, Timer } from 'lucide-react';
import AutoSizer from 'react-virtualized-auto-sizer';
import { FixedSizeList as List, ListChildComponentProps } from 'react-window';
import { Button } from '../ui/Button';
import { ReaderSpecifications } from './ReaderSpecifications';
import { BatchSaveInfo, ScanStats, Tag } from '../../types';
import type { ScanExclusions } from '../../hooks/useScanLogic';

interface ScannerTabProps {
  activity?: string;
  tableFocus?: boolean;
  onToggleFocus?: () => void;
  gen2?: Gen2Controller;
  mode: ScanMode;
  onChangeMode: (mode: ScanMode) => void;
  settings?: Settings;
  onOpenSettings?: () => void;
  isConnected: boolean;
  isBusy: boolean;
  isScanning: boolean;
  activeScanType: 'interactive' | 'batch' | null;
  scanStartedAt: number | null;
  scanStoppedAt: number | null;
  removeStaleTags: boolean;
  staleRemoveMs: number;
  onChangeRemoveStaleTags: (enabled: boolean) => void;
  onChangeStaleRemoveMs: (value: number) => void;
  onStartScan: (options?: Wire) => void;
  onStopScan: () => void;
  onStartBatch: (options?: Wire) => void;
  onStopBatch: () => void;
  onClear: () => void;
  tags: Tag[];
  stats: ScanStats;
  onApplyPreset: (mode: Preset) => void;
  isBatchSaving: boolean;
  batchSaveInfo: BatchSaveInfo;
  exclusions: ScanExclusions;
  onChooseTag: (epc: string) => void;
  onOpenStorage: () => void;
}

const count = (n: number) => Math.max(0, Math.trunc(n || 0)).toLocaleString();
const duration = (start: number | null, end: number | null) => {
  const seconds = start && end ? Math.max(0, Math.floor((end - start) / 1000)) : 0;
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(n => String(n).padStart(2, '0')).join(':');
};

interface TagRowData {
  rows: Tag[];
  mobile: boolean;
  tracking: boolean;
  scanning: boolean;
  epcContent: (tag: Tag) => React.ReactNode;
  actions: (tag: Tag) => React.ReactNode;
}

const TagRow = ({ index, style, data }: ListChildComponentProps<TagRowData>) => {
  const { rows, mobile, tracking, scanning, epcContent, actions } = data;
  const tag = rows[index];
  const rssi = tag.lastRssi ?? tag.rssi;
  const signal = rssi == null ? '—' : `${rssi}${rssi < 0 ? ' dBm' : ''}`;
  const reading = scanning && tag.count > 0 && tag.visibility === 'active';
  const status = tag.count === 0 ? 'Not read yet' : !scanning ? 'Scan stopped' : reading ? 'Reading' : 'Not seen recently';
  const statusContent = <span className={`text-xs ${reading ? 'text-emerald-700' : 'text-slate-500'}`} title={tag.count > 0 ? `Last seen: ${new Date(tag.lastSeen ?? tag.timestamp).toLocaleString()}` : 'No reads since the latest scan or clear'}>{status}</span>;
  if (mobile) return <div style={style} className="px-3 pb-3"><article className="rounded-lg border border-slate-200 p-3">
    {epcContent(tag)}
    {tracking && <div className="mt-2">{statusContent}</div>}
    <div className="mt-3 flex justify-between text-xs text-slate-500"><span>Signal <strong className="ml-1 text-slate-700">{signal}</strong></span><span>Reads <strong className="ml-1 text-slate-700">{count(tag.count)}</strong></span></div>
    <div className="mt-2 border-t border-slate-100 pt-1">{actions(tag)}</div>
  </article></div>;
  return <div style={style} className={`scan-table-row ${tracking ? 'scan-table-tracked' : ''} bg-white hover:bg-slate-50`} role="row">
    <span role="cell" className="text-xs text-slate-400">{index + 1}</span>
    <div role="cell">{epcContent(tag)}</div>
    {tracking && <div role="cell">{statusContent}</div>}
    <span role="cell" className="font-mono text-xs text-slate-600">{signal}</span>
    <span role="cell" className="font-mono text-slate-700">{count(tag.count)}</span>
    <div role="cell">{actions(tag)}</div>
  </div>;
};

export const ScannerTab: React.FC<ScannerTabProps> = (props) => {
  const { tableFocus = false, onToggleFocus, gen2, mode } = props;
  const timed = mode !== 'epc' && gen2 ? mode : null;
  const result = timed ? gen2?.results[timed] : undefined;
  const running = Boolean(timed && gen2?.stage === 'scanning');
  const [showOptions, setShowOptions] = useState(false);
  const [timedDraft, setTimedDraft] = useState<Partial<Record<TimedMode, TimedFields>>>({});
  const fields = timed ? timedDraft[timed] ?? defaultFields(timed, result) : null;
  const readerNotice = gen2 && (gen2.noticeFor === 'reader' || gen2.noticeFor === timed || gen2.stage === 'blocked');
  const scanStartedAt = timed ? result?.startedAt ?? null : props.scanStartedAt;
  const scanStoppedAt = timed ? result?.stoppedAt ?? null : props.scanStoppedAt;
  const page = useRef<HTMLDivElement>(null);
  const list = useRef<List<TagRowData>>(null);
  const scrollInRows = useRef(0);
  useEffect(() => {
    // Resize only the viewport. Keep the same list, session and selected panel.
    if (page.current) page.current.scrollTop = 0;
  }, [tableFocus, mode]);
  const [panel, setPanel] = useState<'live' | 'excluded'>('live');
  const [now, setNow] = useState(Date.now());
  const [mobile, setMobile] = useState(() => window.innerWidth < 640);
  const [copied, setCopied] = useState('');
  const [copyError, setCopyError] = useState('');
  const [controlError, setControlError] = useState('');
  const [pending, setPending] = useState(false);
  const pendingRef = useRef(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [sessionOn, setSessionOn] = useState(false);
  const [options, setOptions] = useState<SessionOptions>({});

  const start = (mode: 'live' | 'batch') => {
    const action = mode === 'live' ? props.onStartScan : props.onStartBatch;
    return sessionOn ? action(scenario(mode, options, gen2?.caps ?? {})) : action();
  };
  const current = props.isConnected && props.settings;
  const revision = current && current.syncRevision;
  const preset = current && (!revision || (revision.linkProfile && revision.qSession && revision.tagFocus))
    ? presets.find(p => p.id === current.linkProfile && p.q === current.qValue &&
      p.session === current.session && p.focus === current.tagFocus)?.mode : null;
  const [timeoutInput, setTimeoutInput] = useState(String(props.staleRemoveMs));
  const [showGuide, setShowGuide] = useState(false);
  useEffect(() => {
    setSessionOn(false); setOptions({}); setTimedDraft({}); setShowOptions(false);
    setControlError(''); setCopyError(''); setPanel('live');
  }, [props.isConnected, props.settings?.deviceCanonicalId]);
  useEffect(() => {
    if (running || props.isScanning) { setShowOptions(false); setShowGuide(false); }
  }, [running, props.isScanning]);
  const supported = 'bluetooth' in navigator && window.isSecureContext;
  const excludedTags = props.exclusions.tags;
  const excluded = useMemo(() => new Set(excludedTags.map(tag => tag.epc)), [excludedTags]);
  const liveTags = useMemo(() => props.tags.filter(tag => !excluded.has(tag.epc)), [props.tags, excluded]);
  const tracking = panel === 'excluded';
  const rows = tracking ? excludedTags : liveTags;
  const viewStats = tracking ? props.exclusions.stats : props.stats;
  const locked = !props.isConnected || props.isBusy || props.isBatchSaving || pending;
  const batch = props.activeScanType === 'batch';
  const live = props.activeScanType === 'interactive';
  const modeLocked = locked || props.isScanning || !gen2;
  const chooseMode = (next: ScanMode) => {
    if (modeLocked || !canInventory(next, gen2.caps)) return;
    setControlError(''); setCopyError(''); setPanel('live');
    props.onChangeMode(next);
  };
  const startTimed = () => {
    if (!gen2 || !timed || !fields || modeLocked) return;
    if (Object.values(fields).some(v => v.trim() === '')) {
      setShowOptions(true);
      throw new Error('Enter the first word, word count and duration in Scan options.');
    }
    return gen2.start({ mode: timed === 'tid' ? 'tid' : 'mixed', mem: timed === 'user' ? 3 : 2,
      ptr: Number(fields.first), words: Number(fields.words), duration_ms: Number(fields.duration) });
  };
  const activeExcludedCount = props.isScanning && live ? excludedTags.filter(tag => tag.count > 0 && tag.visibility === 'active').length : 0;
  const metrics = tracking ? [
    ['Tags read / tracked', `${count(viewStats.visibleTags)} / ${count(excludedTags.length)}`],
    ['Reading now', count(activeExcludedCount)],
    ['Total reads', count(viewStats.totalReads)],
    ['Reads / second', props.isScanning && live ? viewStats.readsPerSecond.toFixed(0) : '0'],
  ] : [
    ['Tags in view', count(liveTags.length)],
    ['Total reads', count(viewStats.totalReads)],
    ['Reads / second', props.isScanning && live ? viewStats.readsPerSecond.toFixed(0) : '0'],
    ['Excluded tags', count(excludedTags.length)],
  ];

  useEffect(() => {
    const query = window.matchMedia('(max-width: 639px)');
    const update = () => setMobile(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    if (!props.isScanning && !running) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [props.isScanning, running]);
  useEffect(() => setTimeoutInput(String(props.staleRemoveMs)), [props.staleRemoveMs]);
  useEffect(() => () => { if (copyTimer.current) clearTimeout(copyTimer.current); }, []);

  const run = async (action: () => void) => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    setControlError('');
    try { await action(); } catch (error) {
      setControlError(error instanceof Error ? error.message : 'The reader could not complete the action.');
    } finally { pendingRef.current = false; setPending(false); }
  };
  const copy = async (epc: string) => {
    try {
      await navigator.clipboard.writeText(epc);
      setCopyError('');
      setCopied(epc);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(''), 1800);
    } catch { setCopyError('Select the identifier and copy it manually.'); }
  };
  const identifier = (value: string, label: string) => <div className="flex min-w-0 items-center gap-2">
    <span className={`select-text font-mono text-[13px] font-medium text-slate-800 ${mobile ? 'break-all' : 'truncate'}`} title={value}>{value}</span>
    <button className="shrink-0 rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-blue-600" onClick={() => void copy(value)}
      aria-label={'Copy ' + label + ' ' + value}>{copied === value ? <Check size={14} /> : <Copy size={14} />}</button>
  </div>;
  const epcContent = (tag: Tag) => identifier(tag.epc, 'EPC');
  const actions = (tag: Tag) => <div className="flex justify-end gap-1">
    <button className="text-action" onClick={() => props.onChooseTag(tag.epc)}>Find tag</button>
    <button className="text-action !text-slate-500" onClick={() => tracking ? props.exclusions.restoreTag(tag.epc) : props.exclusions.excludeTag(tag.epc)}>{tracking ? 'Restore' : 'Exclude'}</button>
  </div>;
  const rowHeight = mobile
    ? (tableFocus ? 112 : 152) + (tracking ? 26 : 0)
    : tableFocus ? 38 : 46;
  // Store the fractional row offset rather than pixels, since focus changes density.
  useLayoutEffect(() => {
    if (scrollInRows.current) list.current?.scrollTo(Math.round(scrollInRows.current * rowHeight));
  }, [rowHeight]);
  const rowData: TagRowData = { rows, mobile, tracking, scanning: props.isScanning && live, epcContent, actions };

  return <div ref={page} className="page-content scan-page">
    <section className="scan-controls shrink-0 space-y-2" aria-label="Scan controls">
      <div data-timed={timed || undefined} className="scan-toolbar rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="scan-actions">
          <select className="scan-mode" aria-label="Scan mode" value={mode} disabled={modeLocked}
            onChange={e => chooseMode(e.target.value as ScanMode)}>
            {(Object.keys(scanModes) as ScanMode[]).map(key =>
              <option key={key} value={key} disabled={!canInventory(key, gen2?.caps)}>{scanModes[key]}</option>)}
          </select>
          {timed && gen2 ? <Button variant={running ? 'danger' : 'primary'}
            disabled={!running && (locked || !canInventory(timed, gen2.caps))}
            onClick={() => running ? void gen2.stop() : void run(startTimed)}>
            {running ? <Square size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
            {running ? 'Stop scan' : 'Start scan'}
          </Button> : <>
            <Button variant={live ? 'danger' : 'primary'} disabled={locked || batch} onClick={() => void run(live ? props.onStopScan : () => start('live'))}>
              {live ? <Square size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}{live ? 'Stop scan' : 'Start scan'}
            </Button>
            <Button variant={batch ? 'danger' : 'outline'} disabled={locked || live} onClick={() => void run(batch ? props.onStopBatch : () => start('batch'))}>{batch ? 'Stop & save batch' : 'Scan to device'}</Button>
          </>}
          {!tableFocus && <button type="button" className="text-action scan-options-toggle" aria-controls="scan-options"
            aria-expanded={showOptions} aria-label="Scan options" title={!timed && sessionOn ? 'Session options on' : 'Scan options'} onClick={() => { setShowGuide(false); setShowOptions(!showOptions); }}>
            <SlidersHorizontal size={16} aria-hidden="true" />Scan options
            {!timed && sessionOn && <span className="status-dot" aria-hidden="true" />}
            <ChevronDown size={14} aria-hidden="true" className={showOptions ? 'rotate-180' : ''}/>
          </button>}
        </div>
        {props.activity && <span className="scan-activity text-sm text-slate-600" role="status" aria-label="Device activity">
          <span className="status-dot" aria-hidden="true" />{props.activity}
        </span>}
        <div className="scan-tools">
          <span className="scan-elapsed text-xs text-slate-500">
            <Timer size={16} aria-hidden="true" />
            <span className="hidden 2xl:inline">Elapsed</span>
            <span className="font-mono text-sm text-slate-800">{duration(scanStartedAt, props.isScanning || running ? now : scanStoppedAt)}</span>
          </span>
          {!tableFocus && <button type="button" className="text-action scan-guide-toggle" title={showGuide ? 'Hide quick guide' : 'Quick guide'}
            onClick={() => { setShowOptions(false); setShowGuide(!showGuide); }} aria-expanded={showGuide} aria-controls="scan-guide">
            <CircleHelp size={16} aria-hidden="true" />
            <span>{showGuide ? 'Hide quick guide' : 'Quick guide'}</span>
          </button>}
          {onToggleFocus && <Button variant="outline" size="sm" onClick={onToggleFocus}
            aria-controls="tag-results" aria-pressed={tableFocus}
            title={tableFocus ? 'Exit focus (Esc)' : 'Expand table'}>
            {tableFocus ? <Minimize2 size={16} aria-hidden="true" /> : <Maximize2 size={16} aria-hidden="true" />}
            {tableFocus ? 'Exit focus' : 'Expand table'}
          </Button>}
        </div>
      </div>
      {controlError && <p role="alert" className="text-sm text-red-700">{controlError}</p>}
      {readerNotice && gen2?.error && <p role="alert" className="text-sm text-red-700">{gen2.error}</p>}
      {timed && readerNotice && gen2?.info && <p role="status" className="text-sm text-emerald-700">{gen2.info}</p>}
      {!timed && (batch || props.isBatchSaving || props.batchSaveInfo.state === 'saved' || props.batchSaveInfo.state === 'save_failed') && <div className="rounded-lg border border-blue-100 bg-blue-50 px-4 py-3 text-sm text-blue-900" role="status">
        {props.isBatchSaving ? `Saving on device · ${Math.round(props.batchSaveInfo.progress)}%` : props.batchSaveInfo.state === 'save_failed' ? 'The device could not save this batch. Check Diagnostics before starting again.' : batch ? 'Tags are being stored on the reader. Stop & save batch, then open Saved data to download them.' : 'Batch saved. Open Saved data to download and export your tags.'}
        {!props.isBatchSaving && !batch && props.batchSaveInfo.state === 'saved' && <button className="text-action ml-2" onClick={props.onOpenStorage}>Open saved data →</button>}
      </div>}
    </section>
    <section id="scan-options" aria-label="Optional scan settings" className="scan-options shrink-0 space-y-4 rounded-lg border border-slate-200 bg-white p-4" hidden={tableFocus || !showOptions}>
      {timed && fields && <TimedOptions mode={timed} value={fields} disabled={locked}
        change={v => setTimedDraft(current => ({...current, [timed]: v}))}/>}
      {props.isConnected && props.settings && <ReaderSpecifications settings={props.settings}
        openSettings={props.onOpenSettings} locked={locked || props.isScanning} />}
      <fieldset disabled={locked || props.isScanning}>
        <legend className="mb-2 text-sm font-semibold">RF presets</legend>
        <div className="grid gap-2 md:grid-cols-3">{presets.map(p => <button type="button" key={p.mode} aria-label={p.label}
          aria-describedby={'profile-' + p.mode + '-purpose'} aria-pressed={preset === p.mode}
          className="scan-preset rounded-lg border p-3 text-left transition-colors"
          onClick={() => void run(() => props.onApplyPreset(p.mode))}>
          <span className="block text-sm font-semibold">{p.label} · {p.id}</span>
          <span id={'profile-' + p.mode + '-purpose'} className="mt-1 block text-xs leading-5">
            {p.purpose}
            <span className="block font-medium text-blue-700">{profileDetails(p.id)}</span>
            <span className="block">Q{p.q} · S{p.session} · Tag Focus {p.focus ? 'on' : 'off'}</span>
          </span>
        </button>)}</div>
        <p className="mt-2 text-xs text-slate-500">Selecting a preset applies its RF settings immediately.</p>
      </fieldset>
      {!timed && gen2?.caps.scn === 1 && <div className="space-y-3">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" disabled={locked || props.isScanning} checked={sessionOn}
            onChange={e => setSessionOn(e.target.checked)} />
          Session options
        </label>
        {sessionOn && <ScenarioOptions value={options} onChange={setOptions}
          goal={gen2.caps.goal === 1} disabled={locked || props.isScanning}/>}
      </div>}
      {!timed && <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3">
        <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={props.removeStaleTags} onChange={e => props.onChangeRemoveStaleTags(e.target.checked)} />Hide tags not seen for</label>
        <input aria-label="Hide stale tags after milliseconds" className="w-24 rounded-md border border-slate-200 px-3 py-2 text-sm" type="number" min={100} max={60000} step={100} disabled={!props.removeStaleTags} value={timeoutInput} onChange={e => setTimeoutInput(e.target.value)} onBlur={() => { const value = Math.max(100, Math.min(60000, Number(timeoutInput) || props.staleRemoveMs)); props.onChangeStaleRemoveMs(value); setTimeoutInput(String(value)); }} /><span className="text-xs text-slate-500">ms · Live only</span>
      </div>}
    </section>
    {!tableFocus && showGuide && <ol id="scan-guide" className="guide-strip shrink-0" aria-label="Getting started">
      {[
        ['Connect the reader', 'Power on the NHR-10C, then select Connect device.'],
        ['Choose a mode', 'EPC for stock counts. TID and paired reads require compatible firmware.'],
        ['Scan', timed ? 'Set the memory range and duration in Scan options. Export results as CSV.' : 'Start scan shows live results. Scan to device replaces the saved batch.'],
      ].map(([title, detail], index) => <li key={title} className={`guide-step ${index < (props.isConnected ? props.tags.length ? 2 : 1 : 0) ? 'done' : index === (props.isConnected ? props.tags.length ? 2 : 1 : 0) ? 'current' : ''}`}>
        <span className="guide-number">{index + 1}</span><div><p className="text-sm font-medium text-slate-800">{title}</p><p className="mt-1 text-xs leading-5 text-slate-500">{detail}</p></div>
      </li>)}
    </ol>}
    <section id="tag-results" className="tag-results flex flex-col rounded-xl border bg-white shadow-sm" aria-label="Tag results">
      {copyError && <p className="px-4 py-2 text-sm text-amber-700" role="status">{copyError}</p>}
      {timed && gen2 && fields ? <TimedInventory key={timed} reader={gen2} mode={timed} fields={fields}
        mobile={mobile} focus={tableFocus} locked={locked} identifier={identifier} onFind={props.onChooseTag}/> : <>
        <div className="scan-result-tools flex flex-wrap items-center justify-between gap-2 border-b border-slate-200">
          <h1 className="text-lg font-semibold leading-tight text-slate-900">
            {tracking ? 'Excluded EPC tracking' : 'Live EPC inventory'}
          </h1>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <div className="flex rounded-lg bg-slate-100 p-1" role="group" aria-label="Result view">
              <button className={`rounded-md px-3 py-1.5 text-xs ${panel === 'live' ? 'bg-white font-semibold text-slate-900 shadow-sm' : 'text-slate-500'}`} onClick={() => setPanel('live')} aria-pressed={panel === 'live'}>Live <span className="sr-only">{liveTags.length}</span></button>
              <button className={`rounded-md px-3 py-1.5 text-xs ${panel === 'excluded' ? 'bg-white font-semibold text-slate-900 shadow-sm' : 'text-slate-500'}`} onClick={() => setPanel('excluded')} aria-pressed={panel === 'excluded'}>Excluded <span className="sr-only">{excludedTags.length}</span></button>
            </div>
            <button className="text-action disabled:opacity-40" disabled={!viewStats.totalReads} onClick={tracking ? props.exclusions.clear : props.onClear} title={tracking ? 'Reset excluded read counts and signal data; keep the tracked EPC list' : 'Clear live results; keep excluded measurements'}>{tracking ? 'Clear excluded' : 'Clear results'}</button>
            {tracking && <button className="text-action !text-slate-500 disabled:opacity-40" disabled={!excludedTags.length} onClick={props.exclusions.restoreAll} title="Move every tracked EPC back to the live group">Restore all</button>}
          </div>
        </div>
        <div className="scan-metrics-compact shrink-0" aria-label="Scan statistics">
          {metrics.map(([label, value], i) => <div className="scan-metric-compact" key={label}><p className="text-[11px] text-slate-500">{label}</p><p className={`mt-0.5 text-lg font-semibold leading-none tabular-nums ${i === 0 ? 'text-blue-600' : 'text-slate-800'}`}>{value}</p></div>)}
        </div>
        {tracking && <p className="tracking-help border-b border-slate-100 px-4 py-2 text-xs leading-5 text-slate-500">Reading now counts tags seen in the last 1.2 seconds. Clear excluded keeps the EPC list.</p>}
        {rows.length === 0 ? <div className="scan-empty flex flex-1 flex-col items-center justify-center px-5 py-5 text-center">
          <Radio size={32} strokeWidth={1.5} aria-hidden="true" className="mb-3 text-blue-600" />
          <h2 className="text-base font-semibold text-slate-800">{panel === 'excluded' ? 'No excluded tags' : !props.isConnected ? 'Connect your reader' : batch ? 'Batch scan is running on the reader' : live ? 'Listening for tags…' : 'Ready to scan'}</h2>
          <p className="mt-2 max-w-md text-sm leading-6 text-slate-500">{panel === 'excluded' ? 'Use Exclude on the EPCs you want to track separately. Monitor their read counts and detection status here without other tags affecting the statistics.' : !supported ? 'Open this page in Chrome or Edge with Web Bluetooth enabled. Use HTTPS or localhost to connect your reader.' : !props.isConnected ? 'Turn on Bluetooth, then select Connect device above.' : batch ? 'Stop and save the batch, then retrieve it from Saved data.' : live ? 'Bring a tag into the antenna field. Results will appear here automatically.' : 'Point the reader at your tags, then select Start scan.'}</p>
        </div> : <div className="scan-rows flex min-h-0 flex-1 flex-col overflow-x-auto" role={mobile ? undefined : 'table'} aria-label="RFID tags" aria-rowcount={mobile ? undefined : rows.length + 1}>
          {!mobile && <div className={`scan-table-row ${tracking ? 'scan-table-tracked' : ''} h-10 shrink-0 bg-slate-50 text-xs text-slate-500`} role="row">{['#', 'EPC', ...(tracking ? ['Status'] : []), 'Signal', 'Reads', 'Actions'].map(text => <span key={text} role="columnheader">{text}</span>)}</div>}
          <div className="min-h-0 flex-1 pt-2 sm:pt-0">
            <AutoSizer>{({ height, width }) => (
              <List ref={list} height={height} width={mobile ? width : Math.max(tracking ? 870 : 720, width)}
                itemCount={rows.length} itemSize={rowHeight} itemKey={index => rows[index].epc}
                onScroll={({ scrollOffset }) => { scrollInRows.current = scrollOffset / rowHeight; }}
                itemData={rowData}>
                {TagRow}
              </List>
            )}</AutoSizer>
          </div>
        </div>}
      </>}
    </section>
  </div>;
};
