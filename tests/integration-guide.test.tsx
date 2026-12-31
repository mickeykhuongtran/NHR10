import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import IntegrationGuide from '../components/guide/IntegrationGuide';
import { chapters, commands, responseExamples } from '../components/guide/reference';
import { readFileSync } from 'node:fs';
const catalogue = JSON.parse(readFileSync('public/integration-manual/api-reference.json','utf8'));

let root:Root, view:HTMLDivElement;
const close = vi.fn();
const show = (fragment:string) => {
  window.history.replaceState(null, '', '/integration-manual#' + fragment);
  act(() => root.render(<IntegrationGuide onClose={close}/>));
};
const button = (label:string) => {
  const el = [...view.querySelectorAll('button')].find(b => b.textContent === label || b.getAttribute('aria-label') === label);
  if (!el) throw Error('Missing button ' + label);
  return el;
};
const click = (label:string) => act(() => button(label).click());
const code = (name:string) => JSON.parse(view.querySelector('pre[aria-label="'+name+'"]')!.textContent!);

beforeEach(() => {
  close.mockClear();
  view = document.createElement('div');
  document.body.append(view);
  root = createRoot(view);
});
afterEach(() => {
  act(() => root.unmount());
  view.remove();
  window.history.replaceState(null,'','/');
  vi.restoreAllMocks();
});

it('includes each published command exactly once and keeps every guide chapter', () => {
  expect(commands.map(c=>c.label).sort()).toEqual(catalogue.commands.map(c=>c.label).sort());
  expect(chapters.map(c=>c.id)).toEqual(['sdk','connection','workflows','data','firmware']);
  expect(commands.find(c=>c.id==='SCN')?.examples).toHaveLength(5);
  expect(responseExamples('send_file')).toEqual({});
});
it('renders identity and copies exactly the sample on screen without opening another window',async ()=>{
  const copy=vi.fn().mockResolvedValue(undefined);
  const original=Object.getOwnPropertyDescriptor(navigator,'clipboard');
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:copy}});
  try {
    show('DI');
    expect(view.querySelector('iframe,script,[target="_blank"]')).toBeNull();
    expect(code('request')).toEqual({cmd:'DI'});
    expect(code('response')).toMatchObject({cmd:'DI',fw:'1.1.0-dev.28-ble.3',hw:'REV-C'});
    await act(async () => { button('Copy response').click(); });
    expect(copy).toHaveBeenCalledWith(view.querySelector('pre[aria-label="response"]')!.textContent);
    click('Back to controller');
    expect(close).toHaveBeenCalledOnce();
  } finally {
    if (original) Object.defineProperty(navigator,'clipboard',original);
    else Reflect.deleteProperty(navigator,'clipboard');
  }
});
it('searches secondary opcodes and links to the matching sample',()=>{
  show('DI');
  const search = view.querySelector('input')!;
  const fill = (text:string) => act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(search,text);
    search.dispatchEvent(new Event('input',{bubbles:true}));
  });
  fill('nonexistent-opcode');
  expect(view.textContent).toContain('No matching topics');
  fill('slp');
  act(()=>{ search.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})); });
  expect(code('request')).toEqual({cmd:'SLP',val:13});
  expect(location.hash).toBe('#GLP/SLP');
  expect(search.value).toBe('');
});
it('switches scan modes and renders the correct bank, ACK and stop samples',()=>{
  show('SCN');
  click('EPC + TID');
  expect(code('request').mem).toBe(2);
  click('EPC + User');
  expect(code('request')).toMatchObject({cmd:'SCN',mode:'mixed',mem:3,words:1});
  expect(code('response').mem).toBe(3);
  click('Busy');
  expect(code('response')).toMatchObject({cmd:'SCN',status:'err',code:'busy'});
  click('Batch');
  click('Stopped');
  expect(code('response')).toMatchObject({cmd:'XB',reason:'max_epcs',count:25});
  click('TID');
  expect(code('request').mode).toBe('tid');
  expect(code('response').mode).toBe('tid');
});
it('shows actual BLE transports, including the literal FF02 request, and keeps the offline downloads',()=>{
  show('send_file');
  expect(view.querySelector('pre')!.textContent).toBe('send_file');
  expect(view.querySelector('.ig-kind')?.textContent).toContain('Read');
  click('FF02 · Write');
  expect(location.hash).toBe('#connection');
  expect(view.textContent).toContain('0000ff03-0000-1000-8000-00805f9b34fb');
  expect(view.querySelectorAll('a[download]').length).toBeGreaterThanOrEqual(2);
});
it('opens legacy links inside the guide, prints collapsed SDK details and restores them',()=>{
  show('ble-methods');
  expect(view.querySelector('h1')!.textContent).toBe('SDK quick start');
  click('Firmware update · optional');
  const closed = [...view.querySelectorAll<HTMLDetailsElement>('details:not([open])')];
  expect(closed.length).toBeGreaterThan(0);
  window.dispatchEvent(new Event('beforeprint'));
  expect(closed.every(el=>el.open)).toBe(true);
  window.dispatchEvent(new Event('afterprint'));
  expect(closed.every(el=>!el.open)).toBe(true);
});
