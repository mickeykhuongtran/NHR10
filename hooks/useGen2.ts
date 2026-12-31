import { useCallback, useEffect, useRef, useState } from 'react';
import { bleService } from '../services/bleService';
import { advancedCommand, AdvancedSpec, Capabilities, Frame, readCommand, readResult, Report,
  ReportTable, timedMode, type TimedMode, supportsSessions, supportsMixedQuery, Wire } from '../utils/gen2';
import type { ConnectionStatus } from '../types';

type Stage = 'idle' | 'checking' | 'reading' | 'starting' | 'scanning' | 'stopping' | 'restoring' | 'blocked';
export type InventoryRun = {
  spec: AdvancedSpec; rows: Report[]; gaps: number; restarts: number;
  startedAt: number; stoppedAt: number | null;
};
const message = (e: unknown) => e instanceof Error ? e.message : 'Reader command failed.';

export function useGen2(status: ConnectionStatus, version: string, device: string) {
  const [caps, setCaps] = useState<Capabilities>({});
  const [stage, setStage] = useState<Stage>('idle');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  // Keep one bounded result per mode, isolated from Live, Batch and targeted reads.
  const [results, setResults] = useState<Partial<Record<TimedMode, InventoryRun>>>({});
  const [noticeFor, setNoticeFor] = useState<TimedMode | 'reader' | 'memory'>('reader');
  const startedAt = useRef(0);
  const [memory, setMemory] = useState<{epc:string; bank:number; ptr:number; data:string} | null>(null);
  const [snapshot, setSnapshot] = useState<Record<string, Wire>>({});
  const current = useRef<Stage>('idle');
  const capture = useRef<ReportTable | null>(null);
  const renderTimer = useRef<number | undefined>(undefined);
  const guardTimer = useRef<number | undefined>(undefined);
  const generation = useRef(0);
  const move = useCallback((next: Stage) => { current.current = next; setStage(next); }, []);
  const busy = useCallback(() => current.current !== 'idle', []);
  const publish = useCallback((finished = false) => {
    clearTimeout(renderTimer.current);
    renderTimer.current = undefined;
    const table = capture.current;
    if (!table) return;
    const snapshot: InventoryRun = {
      spec: table.spec, rows: Array.from(table.entries.values()), gaps: table.gaps,
      restarts: table.restarts, startedAt: startedAt.current, stoppedAt: finished ? Date.now() : null,
    };
    setResults(previous => ({...previous, [timedMode(table.spec)]: snapshot}));
  }, []);

  const refresh = useCallback(async () => {
    if (status !== 'connected' || busy() || !supportsSessions(version)) return;
    const id = generation.current;
    move('checking');
    setNoticeFor('reader');
    setInfo('');
    setError('');
    setCaps({});
    setSnapshot({});
    try {
      const c = await bleService.exchange({cmd:'GCAP'});
      if (generation.current !== id) return;
      const available: Capabilities = {
        scn:c.scn === 1 ? 1 : 0, goal:c.goal === 1 ? 1 : 0, rd:c.rd === 1 ? 1 : 0,
        tid:c.tid === 1 ? 1 : 0, gsstat:c.gsstat === 1 ? 1 : 0,
      };
      setCaps(available);
      if (supportsMixedQuery(version)) {
        const m = await bleService.exchange({cmd:'GMIX'});
        if (id === generation.current && m.mixed === 1 && m.words === 8 && Array.isArray(m.mem)
            && m.mem.includes(2) && m.mem.includes(3)) setCaps({...available, mixed:1});
      }
    } catch (e) {
      if (id === generation.current) setError(message(e));
    } finally {
      if (id === generation.current) move('idle');
    }
  }, [version, status, busy, move]);

  useEffect(() => {
    ++generation.current;
    capture.current = null;
    setResults({});
    setNoticeFor('reader');
    setMemory(null);
    setSnapshot({});
    setCaps({});
    setInfo('');
    setError('');
    move('idle');
    const timer = window.setTimeout(() => void refresh(), 0);
    return () => {
      ++generation.current;
      clearTimeout(timer);
      clearTimeout(guardTimer.current);
      clearTimeout(renderTimer.current);
      renderTimer.current = undefined;
    };
  }, [device, refresh, move]);

  const verifyStop = useCallback(async (reason: string) => {
    const id = generation.current;
    clearTimeout(guardTimer.current);
    move('restoring');
    publish(true);
    capture.current = null;
    try {
      const state = await bleService.exchange({cmd:'GSSTAT'});
      if (id !== generation.current) return;
      if (state.state !== 'idle') throw new Error('Inventory is still active.');
      const tid = await bleService.exchange({cmd:'GTID'});
      if (id !== generation.current) return;
      if (tid.mode !== 'epc' || tid.words !== 0) throw new Error('EPC mode was not restored.');
      setInfo(reason + ' · EPC mode restored');
      move('idle');
    } catch (e) {
      if (id === generation.current) {
        setError(message(e) + ' Disconnect and check the reader before scanning again.');
        move('blocked');
      }
    }
  }, [move, publish]);

  const receive = useCallback((d: Wire) => {
    const table = capture.current;
    const frame = d.cmd === 'tid_tags' || d.cmd === 'mixed_tags' || d.cmd === 'gen2_invalid';
    if (!table) return frame;
    if (frame) {
      try {
        if (d.cmd === 'gen2_invalid') throw new Error('Invalid frame. Check results before export.');
        table.append(d as unknown as Frame);
        if (renderTimer.current === undefined) renderTimer.current = window.setTimeout(publish, 200);
      } catch (e) { setError(message(e)); }
      return true;
    }
    if (d.cmd === 'X') {
      if (d.status !== 'ok') setError('Stop was not confirmed.');
      void verifyStop(d.reason === 'duration_ms' ? 'Time limit reached' : 'Session ended');
      return true;
    }
    return false;
  }, [publish, verifyStop]);

  const start = async (spec: AdvancedSpec) => {
    if (status !== 'connected' || busy()) return;
    const id = generation.current;
    setError(''); setInfo('');
    try {
      setNoticeFor(timedMode(spec));
      const command = advancedCommand(spec, caps);
      move('starting');
      const before = await bleService.exchange({cmd:'GTID'});
      if (id !== generation.current) return;
      if (before.mode !== 'epc' || before.words !== 0) throw new Error('Confirm idle EPC mode first.');
      const table = new ReportTable(spec);
      startedAt.current = Date.now();
      capture.current = table;
      publish();
      const ack = await bleService.exchange(command);
      if (generation.current !== id || capture.current !== table) return;
      if (ack.status !== 'ok' || ack.mode !== spec.mode || ack.words !== spec.words || ack.ptr !== spec.ptr ||
          (spec.mode === 'mixed' && ack.mem !== spec.mem)) {
        setError('Unexpected start confirmation. Checking reader state.');
        await verifyStop('Start not confirmed');
        return;
      }
      move('scanning');
      guardTimer.current = window.setTimeout(() => {
        if (capture.current !== table) return;
        setError('No automatic stop received. Review the partial results.');
        void verifyStop('Checking timeout');
      }, spec.duration_ms + 3000);
    } catch (e) {
      if (id !== generation.current) return;
      if (capture.current) publish(true);
      capture.current = null;
      setError(message(e));
      move('idle');
    }
  };

  const stop = async () => {
    if (current.current !== 'scanning') return;
    const id = generation.current;
    move('stopping');
    try {
      await bleService.exchange({cmd:'X'});
      // The notification handler also receives automatic X and verifies restoration once.
    } catch (e) {
      if (id === generation.current && capture.current) {
        setError(message(e));
        await verifyStop('Stop not confirmed');
      }
    }
  };

  const read = async (epc:string, bank:number, ptr:number, words:number) => {
    if (status !== 'connected' || busy()) return;
    const id = generation.current;
    setNoticeFor('memory');
    setMemory(null); setError(''); setInfo('');
    move('reading');
    try {
      const cmd = readCommand(epc.trim(), bank, ptr, words, caps);
      const reply = await bleService.exchange(cmd);
      if (id === generation.current) setMemory({epc:cmd.epc, bank, ptr, data:readResult(cmd, reply)});
    } catch (e) {
      if (id === generation.current) setError(message(e));
    } finally { if (id === generation.current) move('idle'); }
  };

  const inspect = async () => {
    if (status !== 'connected' || busy() || !caps.gsstat) return;
    const id = generation.current;
    setNoticeFor('reader'); setInfo(''); setError(''); setSnapshot({}); move('checking');
    try {
      const values: Record<string,Wire> = {};
      for (const cmd of ['GSSTAT', 'GMASK', 'GRP', ...(caps.tid ? ['GTID'] : [])]) {
        values[cmd] = await bleService.exchange({cmd});
        if (id !== generation.current) return;
        if (cmd === 'GSSTAT' && values[cmd].state !== 'idle') break;
      }
      setSnapshot(values);
    } catch (e) {
      if (id === generation.current) setError(message(e));
    } finally { if (id === generation.current) move('idle'); }
  };

  const clearResult = (mode: TimedMode) => {
    if (busy()) return;
    setResults(previous => ({...previous, [mode]: undefined}));
    if (noticeFor === mode) { setError(''); setInfo(''); }
  };

  return {caps, stage, results, clearResult, noticeFor, info, error, memory, snapshot, start, stop, refresh, inspect, read, receive, busy};
}
export type Gen2Controller = ReturnType<typeof useGen2>;
