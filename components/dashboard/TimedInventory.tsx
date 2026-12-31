import React, { useLayoutEffect, useRef } from 'react';
import AutoSizer from 'react-virtualized-auto-sizer';
import { FixedSizeList as List, type ListChildComponentProps } from 'react-window';
import { Download, Radio } from 'lucide-react';
import type { Gen2Controller, InventoryRun } from '../../hooks/useGen2';
import { scanModes, type Report, type TimedMode } from '../../utils/gen2';
import { Button } from '../ui/Button';

export type TimedFields = { first: string; words: string; duration: string };
export const defaultFields = (mode: TimedMode, result?: InventoryRun): TimedFields => ({
  first: String(result?.spec.ptr ?? 0),
  words: String(result?.spec.words ?? (mode === 'user' ? 1 : 6)),
  duration: String(result?.spec.duration_ms ?? 5000),
});

const bank = (mode: TimedMode) => mode === 'user' ? 'User' : 'TID';

export function TimedOptions({mode, value, change, disabled}: {
  mode: TimedMode; value: TimedFields; change: (v: TimedFields) => void; disabled: boolean;
}) {
  const field = (id: keyof TimedFields, title: string, min: number, max: number) =>
    <label>{title}<input type="number" required min={min} max={max} value={value[id]}
      onChange={e => change({...value, [id]: e.target.value})}/></label>;
  return <fieldset disabled={disabled} className="rf-fields timed-options">
    {field('first', 'First word', 0, 65535)}
    {field('words', 'Word count', 1, 8)}
    {field('duration', 'Duration (ms)', mode === 'tid' ? 100 : 500, 60000)}
    <p className="rf-full">Each word is 16 bits. {mode === 'user'
      ? 'Choose a range available in the tag’s User memory.'
      : 'Use 6 words for a 96-bit TID. A shorter segment may match several tags.'}</p>
  </fieldset>;
}

function download(data: InventoryRun) {
  const label = data.spec.mem === 2 ? 'TID' : 'User';
  // Preserve the existing CSV layout, including the empty EPC field for TID-only reads.
  const csv = ['EPC,' + label + ',RSSI,Reads',
    ...data.rows.map(r => [r.epc, r.value, r.signal, r.total].join(','))].join('\r\n');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([csv], {type: 'text/csv;charset=utf-8'}));
  link.download = 'NHR10-' + data.spec.mode + '-' + label + '.csv';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

interface RowData {
  rows: Report[];
  mobile: boolean;
  mode: TimedMode;
  identifier: (value: string, label: string) => React.ReactNode;
  onFind: (epc: string) => void;
}
const Row = ({ data, index, style }: ListChildComponentProps<RowData>) => {
  const { rows, mode, identifier, mobile, onFind } = data;
  const row = rows[index];
  const rssi = row.signal + ' dBm';
  const reads = row.total.toLocaleString();
  const find = row.epc && <button title="Find by EPC. Tags sharing this EPC respond together." className="text-action" onClick={() => onFind(row.epc)}>Find tag</button>;
  if (mobile) return <div style={style} className="px-3 pb-2">
    <article className="timed-card rounded-lg border border-slate-200 px-3">
      {row.epc && <div><span>EPC</span>{identifier(row.epc, 'EPC')}</div>}
      <div><span>{bank(mode)}</span>{identifier(row.value, bank(mode))}</div>
      <footer className="flex items-center justify-between text-xs text-slate-600">
        <span>{rssi}</span><span>{reads} reads</span>{find}
      </footer>
    </article>
  </div>;
  return <div style={style} className="scan-table-row timed-row hover:bg-slate-50" role="row">
    <span role="cell" className="text-xs text-slate-400">{index + 1}</span>
    {row.epc && <div role="cell">{identifier(row.epc, 'EPC')}</div>}
    <div role="cell">{identifier(row.value, bank(mode))}</div>
    <span role="cell" className="font-mono text-slate-600">{rssi}</span>
    <span role="cell" className="font-mono">{reads}</span>
    {row.epc && <div role="cell" className="text-right">{find}</div>}
  </div>;
};

const emptyHint = {
  tid: 'Read the chip identifier without the EPC.',
  paired: 'Show a separate row for each EPC and TID combination.',
  user: 'Pair each EPC with data from the tag’s User memory.',
};

export function TimedInventory({reader, mode, fields, mobile, focus, locked, identifier, onFind}: {
  reader: Gen2Controller; mode: TimedMode; fields: TimedFields; focus: boolean; locked: boolean;
} & Omit<RowData, 'rows'>) {
  const data = reader.results[mode];
  const rows = data?.rows ?? [];
  const running = reader.stage === 'scanning';
  const mixed = mode !== 'tid';
  const spec = data?.spec;
  const words = spec?.words ?? fields.words;
  const ms = spec?.duration_ms ?? fields.duration;
  const interval = ms && Number(ms) >= 1000 ? (Number(ms) / 1000) + ' s' : (ms || '—') + ' ms';
  const list = useRef<List<RowData>>(null);
  const offset = useRef(0);
  const rowHeight = mobile ? (mixed ? 148 : 90) : (focus ? 38 : 46);
  useLayoutEffect(() => {
    if (offset.current) list.current?.scrollTo(Math.round(offset.current * rowHeight));
  }, [rowHeight]);
  const stats = [
    ['Distinct records', rows.length], ['Total reads', rows.reduce((sum,r) => sum + r.total, 0)],
    ['Sequence gaps', data?.gaps ?? 0], ['Counter restarts', data?.restarts ?? 0],
  ] as const;
  const columns = ['#', ...(mixed ? ['EPC'] : []), bank(mode), 'Signal', 'Reads', ...(mixed ? ['Actions'] : [])];
  return <>
    <div className="scan-result-tools flex flex-wrap items-center justify-between gap-2 border-b border-slate-200">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h1 className="text-lg font-semibold leading-tight text-slate-900">{scanModes[mode]} inventory</h1>
        <span className="text-sm text-slate-500">
          Word {spec?.ptr ?? (fields.first || '—')} · {words === '' ? '—' : Number(words) * 16 + ' bits'} · {interval}
        </span>
      </div>
      <div className="flex items-center gap-3">
        <Button variant="outline" size="sm" disabled={!rows.length || locked} onClick={() => data && download(data)}>
          <Download size={15}/>Export CSV
        </Button>
        <button className="text-action disabled:opacity-40" disabled={!data || locked} onClick={() => reader.clearResult(mode)}>Clear results</button>
      </div>
    </div>
    <div className="scan-metrics-compact shrink-0" aria-label="Scan statistics">
      {stats.map(([label, value]) => <div className="scan-metric-compact" key={label}>
        <p className="text-slate-500">{label}</p>
        <p className="mt-0.5 text-lg font-semibold leading-none tabular-nums">{value.toLocaleString()}</p>
      </div>)}
    </div>
    {data && (data.restarts > 0 || data.gaps > 0) && <p role="status" className="px-4 py-2 text-sm text-amber-700">
      {data.gaps > 0 && 'Some frames may be missing. '}{data.restarts > 0 && 'Reader counters restarted. Reads include received increments. '}Check totals before export.
    </p>}
    {!rows.length ? <div className="scan-empty flex flex-1 flex-col items-center justify-center gap-2 px-5 text-center">
      <Radio size={32} aria-hidden="true" className="text-blue-600"/>
      <h2 className="font-semibold">{running ? 'Listening for tags…' : data ? 'No matching records' : 'Ready to scan'}</h2>
      <p className="text-sm text-slate-500">{emptyHint[mode]}</p>
    </div> : <div className="scan-rows timed-rows flex min-h-0 flex-1 flex-col overflow-x-auto"
      data-mode={mode} role={mobile ? undefined : 'table'} aria-label="RFID tags" aria-rowcount={mobile ? undefined : rows.length + 1}>
      {!mobile && <div className="scan-table-row timed-row h-10 shrink-0 bg-slate-50 text-xs text-slate-500" role="row">
        {columns.map(title => <span key={title} role="columnheader">{title}</span>)}
      </div>}
      <div className="min-h-0 flex-1 pt-2 sm:pt-0">
        <AutoSizer>{({height,width}) => <List ref={list} height={height}
          width={mobile ? width : Math.max(mixed ? 940 : 550, width)} itemCount={rows.length} itemSize={rowHeight}
          itemKey={i => rows[i].epc + '/' + rows[i].value}
          itemData={{rows, mobile, mode, identifier, onFind}}
          onScroll={({scrollOffset}) => {offset.current = scrollOffset / rowHeight;}}>
          {Row}
        </List>}</AutoSizer>
      </div>
    </div>}
  </>;
}
