import { expect, it } from 'vitest';
import { bands, advancedCommand, decodeAdvanced, ReportTable, lastChannel, scenario, readCommand,
  readResult, supportsSessions, supportsNative, supportsMixedQuery, vnGrid } from '../utils/gen2';
import { prepareSettingApply, parseSettingReading } from '../utils/settingsProtocol';

const mix = {mode:'mixed', mem:2, ptr:1, words:1, duration_ms:500} as const;
const row = (n:number) => [2, 0xaa, 0xff, n, n, 0xd5, 2, 0, 2, 0, 0, 0];
const packet = [78,72,1,3, 0,0,0,0, 2, 2,1,0,1, ...row(1), ...row(2)];
const view = (v:number[]) => new DataView(Uint8Array.from([0,0,...v,0]).buffer,2,v.length);

it('never opts an older reader or the A01 variant into unsupported commands',()=>{
  for (const v of ['1.1.0-dev.24-ui.8.8','1.1.0-dev.26-rf.3','nhr10-c-fct.a01.v02','']) {
    expect(supportsNative(v) || supportsSessions(v) || supportsMixedQuery(v)).toBe(false);
  }
  expect(supportsNative('1.1.0-dev.27-region.2')).toBe(true);
  expect(supportsSessions('1.1.0-dev.27-region.2')).toBe(false);
  expect(supportsSessions('1.1.0-dev.27-session.1')).toBe(true);
  expect(supportsMixedQuery('1.1.0-dev.28-tid.1')).toBe(false);
  expect(supportsMixedQuery('1.1.0-dev.28-mix.1')).toBe(true);
});

it('keeps zeros and never silently drops an unsupported prefix or limit',()=>{
  const caps = {scn:1,goal:1};
  expect(scenario('live',{q:'0',tf:'0',power:'0',prefix:'aa',session:'255',duration_ms:'100',max_epcs:'1024'},caps))
    .toEqual({cmd:'SCN',mode:'live',q:0,tf:0,power:0,prefix:'AA',session:255,duration_ms:100,max_epcs:1024});
  expect(scenario('batch',{max_epcs:'25000',q:''},caps)).toEqual({cmd:'SCN',mode:'batch',max_epcs:25000});
  for (const bad of [{prefix:'a'},{prefix:'00'.repeat(17)},{session:'4'},{tf:'2'},{power:'-1'},
    {q:'16'},{duration_ms:'99'},{duration_ms:'3600001'},{max_epcs:'1025'},{max_epcs:'0'}])
    expect(()=>scenario('live',bad,caps)).toThrow();
  expect(()=>scenario('batch',{max_epcs:'1'},{scn:1})).toThrow();
  expect(()=>scenario('live',{prefix:'ff'},{})).toThrow();
});

it('allows only requested read banks and valid word ranges',()=>{
  expect(advancedCommand(mix,{mixed:1})).toEqual({cmd:'SCN',...mix});
  expect(()=>advancedCommand(mix,{tid:1})).toThrow();
  expect(()=>advancedCommand({...mix,ptr:65535,words:2},{mixed:1})).toThrow();
  expect(()=>advancedCommand({...mix,duration_ms:499},{mixed:1})).toThrow();
  expect(advancedCommand({...mix,mode:'tid',duration_ms:100},{tid:1})).not.toHaveProperty('mem');
  expect(()=>readCommand('AB',2,0,1,{rd:1})).toThrow();
  expect(()=>readCommand('ABCD',2,255,2,{rd:1})).toThrow();
  expect(()=>readCommand('ABCD',0,0,2,{rd:1})).toThrow();
  const cmd=readCommand('abcd',2,0,2,{rd:1});
  const reply={...cmd,status:'ok',data:'0123abcd'};
  expect(readResult(cmd,reply)).toBe('0123ABCD');
  for(const bad of [{data:'0123'},{mem:1},{epc:'CCFF'},{words:1},{ptr:5},{status:'err'}])
    expect(()=>readResult(cmd,{...reply,...bad})).toThrow();
});

it('keeps two equal EPCs with different TIDs and reports gaps across sequence wrap',()=>{
  const table=new ReportTable(mix);
  const frame=decodeAdvanced(view(packet));
  expect(frame.rows[0]).toEqual({epc:'AAFF',value:'0101',delta:2,total:2,signal:-43});
  table.next=0xffffffff;
  table.append({...frame,seq:0xffffffff});
  table.append(frame);
  expect(table.gaps).toBe(0);
  expect(table.entries.size).toBe(2);
  table.append({...frame,seq:3});
  expect(table.gaps).toBe(1);
  expect(()=>table.append({...frame,ptr:0})).toThrow();
  expect(()=>table.append({...frame,mem:3})).toThrow();
});

it('isolates TID-only and rejects incomplete, corrupt or extra bytes',()=>{
  const tid=decodeAdvanced(view([78,72,1,2,0,0,0,0,1,2,0x12,0x34,0xf1,1,0,1,0,0,0]));
  expect(tid.rows[0]).toMatchObject({epc:'',value:'1234',signal:-15});
  expect(()=>new ReportTable(mix).append(tid)).toThrow();
  for(let i=0;i<packet.length;i++) expect(()=>decodeAdvanced(view(packet.slice(0,i)))).toThrow();
  for(const index of [0,2,3,8,9,12,13,19]) {
    const bad=packet.slice();bad[index]=0;
    expect(()=>decodeAdvanced(view(bad))).toThrow();
  }
  expect(()=>decodeAdvanced(view([...packet,0]))).toThrow();
});

it('checks all SDK indices, KOR module limits and the exact VN mapping',()=>{
  expect(Object.keys(bands)).toHaveLength(28);
  expect(lastChannel('KOR',true)).toBe(5);
  expect(lastChannel('KOR',false)).toBe(31);
  for(const [val,[band,max]] of Object.entries(bands)) {
    const gf={cmd:'GF',mode:'template',val,band,min_ch:0,max_ch:max};
    expect(parseSettingReading('region-band',gf)).toMatchObject({val,band,max});
    expect(parseSettingReading('region-band',{...gf,max_ch:max+1})).toBeNull();
  }
  expect(vnGrid(918750,8,4)).toBe(true);
  for(const args of [[918500,9,4],[919250,2,8],[922250,2,4]]) expect(vnGrid(args[0],args[1],args[2])).toBe(false);
  const range=prepareSettingApply({mode:'apply',id:'region-band',value:{selection:'VN',save:false,range:[3,3],extended:true,startKHz:0,count:0,space125KHz:0}});
  expect(range.command).toEqual({cmd:'SF',mode:'native',band:27,min_ch:3,max_ch:3,save:false});
  expect(parseSettingReading('baseband',{val:'53,6,1,0'})).toEqual({profile:53,q:6,session:1,target:0});
  expect(parseSettingReading('baseband',{val:'53,6,4,0'})).toBeNull();
  expect(prepareSettingApply({id:'saved-focus',mode:'apply',value:false}).command).toEqual({cmd:'STF',val:0});
});

it('counts a positive increment after a counter restart but ignores a repeated sequence',()=>{
  const t = new ReportTable(mix);
  const f = decodeAdvanced(view(packet));
  const entry = {...f.rows[0], delta:1, total:1};
  t.append({...f, rows:[entry]});
  t.append({...f, seq:1, rows:[entry]});
  t.append({...f, seq:1, rows:[entry]});
  expect(t.restarts).toBe(1);
  expect(t.entries.get('AAFF/0101')?.total).toBe(2);
  t.append({...f, seq:3, rows:[{...entry,total:4}]});
  expect(t.entries.get('AAFF/0101')?.total).toBe(5);
  expect(t.gaps).toBe(1);
});
