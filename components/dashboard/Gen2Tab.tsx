import React, { useState } from 'react';
import { RefreshCw, ScanLine } from 'lucide-react';
import { PageHeader } from './PageHeader';
import { Button } from '../ui/Button';
import { ScannedTagPicker } from './ScannedTagPicker';
import type { Gen2Controller } from '../../hooks/useGen2';
import type { Tag } from '../../types';
import { supportsSessions, type SessionOptions } from '../../utils/gen2';

const bankName = ['', 'EPC', 'TID', 'User'];

export function Gen2Tab({reader:g, connected, version, locked, tags}:{
  reader:Gen2Controller; connected:boolean; version:string; locked:boolean; tags:Tag[]
}) {
  const [bank, setBank] = useState(2);
  const [target, setTarget] = useState('');
  const [ptr, setPtr] = useState('0');
  const [words, setWords] = useState('6');
  const disabled = locked || !connected || g.caps.rd !== 1;
  return <div className="page-content gen2">
    <PageHeader title="Tag memory"
      actions={<Button variant="outline" size="sm" onClick={g.refresh} disabled={!connected || locked || !supportsSessions(version)}><RefreshCw size={15}/>Check features</Button>} />
    {!connected ? <p className="rf-note">Connect a reader to check memory access.</p>
      : !locked && !g.caps.rd && <p className="rf-note">The reader has not confirmed support for memory reads.</p>}
    <div className="rf-card">
      <form onSubmit={e => { e.preventDefault(); if (!disabled) void g.read(target, bank, Number(ptr), Number(words)); }}>
        <fieldset disabled={disabled} className="rf-fields">
          <div className="rf-full">
            <label>Full target EPC<input className="font-mono" placeholder="Select a scan result or enter hex" value={target}
              required maxLength={32} onChange={e => setTarget(e.target.value.toUpperCase())}/></label>
            <ScannedTagPicker tags={tags} selectedEpc={target} onSelect={setTarget} disabled={disabled} />
            <p>Use a unique EPC. Tags sharing an EPC cannot be selected individually.</p>
          </div>
          <label>Memory bank<select value={bank} onChange={e => {const n=Number(e.target.value); setBank(n); setPtr(n===1?'2':'0'); setWords(n===3?'1':'6');}}>
            <option value={1}>EPC</option><option value={2}>TID</option><option value={3}>User</option>
          </select></label>
          <label>First word<input type="number" required min={0} max={255} value={ptr} onChange={e=>setPtr(e.target.value)}/></label>
          <label>Word count<input type="number" required min={1} max={16} value={words} onChange={e=>setWords(e.target.value)}/></label>
          <Button type="submit" disabled={disabled}><ScanLine size={16}/>Read</Button>
        </fieldset>
      </form>
      {(g.noticeFor === 'memory' || g.noticeFor === 'reader' || g.stage === 'blocked') && g.error &&
        <p role="alert" className="rf-note text-red-700">{g.error}</p>}
    </div>
    {g.memory && <div className="rf-card"><h2>Last verified read</h2>
      <p className="mt-2 break-all font-mono text-sm">EPC {g.memory.epc}</p>
      <p className="my-2 text-sm">{bankName[g.memory.bank]} · word {g.memory.ptr} · {g.memory.data.length/2} bytes</p>
      <code className="break-all text-lg text-blue-700">{g.memory.data.match(/.{4}/g)?.join(' ')}</code></div>}
    <details className="rf-card"><summary>Reader state &amp; supported commands</summary>
      <div className="my-3 flex flex-wrap items-center gap-3">
        <Button size="sm" variant="outline" onClick={g.inspect} disabled={locked || !connected || !g.caps.gsstat}>Read session &amp; mask</Button>
        <span className="text-sm">{Object.entries(g.caps).filter(([,v])=>v===1).map(([k])=>k.toUpperCase()).join(' · ')}</span></div>
      {Object.entries(g.snapshot).map(([cmd,value])=><pre key={cmd} className="mb-1 whitespace-pre-wrap break-all bg-slate-50 p-2 text-xs">{JSON.stringify(value)}</pre>)}
    </details>
  </div>;
}

export function ScenarioOptions({value, onChange, goal, disabled}:{
  value:SessionOptions; onChange:(v:SessionOptions)=>void; goal:boolean; disabled:boolean
}) {
  const change = (name:keyof SessionOptions, v:string) => onChange({...value,[name]:v});
  const input = (key:keyof SessionOptions, label:string, placeholder='Use reader') =>
    <label>{label}<input type={key==='prefix'?'text':'number'} placeholder={placeholder} value={value[key]??''}
      onChange={e=>change(key,e.target.value)}/></label>;
  return <fieldset className="rf-fields rf-scenario" disabled={disabled}>
    {input('prefix','EPC prefix','Whole bytes in hex')}
    {input('power','Power (dBm)')}
    {input('q','Q value')}
    <label>Session<select value={value.session??''} onChange={e=>change('session',e.target.value)}>
      <option value="">Use reader</option>{[0,1,2,3,255].map(n=><option key={n} value={n}>{n===255?'Auto':'S'+n}</option>)}</select></label>
    <label>TagFocus<select value={value.tf??''} onChange={e=>change('tf',e.target.value)}>
      <option value="">Use reader</option><option value="1">On</option><option value="0">Off</option></select></label>
    {goal && <>{input('duration_ms','Stop after (ms)','100–3600000')}{input('max_epcs','Distinct EPC limit','Live 1024 · Batch 25000')}</>}
    <button className="text-action" onClick={()=>onChange({})}>Clear options</button>
    <p className="rf-full">Temporary settings apply only to this scan. Leave a limit blank to stop manually. When both limits are set, the first one reached ends the scan.</p>
  </fieldset>;
}
