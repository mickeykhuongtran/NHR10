import React, { useEffect, useState } from 'react';
import { Check, ChevronDown, Copy, Info, ListCollapse, ListTree } from 'lucide-react';
import { cmdOf, deviceFields, fieldHints, sampleKind, responseExamples, sampleLabel, type Command, type Payload } from './reference';

function highlight(text: string) {
  return text.split(/("(?:\\.|[^"\\])*"|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?)/g).map((token, index, list) =>
    index % 2 === 0 ? token :
    <span key={index} className={token.startsWith('"') ? (list[index + 1]?.startsWith(':') ? 'json-key' : 'json-text') : 'json-value'}>{token}</span>);
}

export function CodeBlock({ label, value, language = 'JSON' }: {label:string; value:Payload; language?:string}) {
  const [compact, setCompact] = useState(false);
  const [feedback, setFeedback] = useState('');
  const text = typeof value === 'string' ? value : JSON.stringify(value, null, compact ? undefined : 2);
  useEffect(() => {
    if (!feedback) return;
    const timeout = window.setTimeout(() => setFeedback(''), 2100);
    return () => clearTimeout(timeout);
  }, [feedback]);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setFeedback('Copied'); }
    catch { setFeedback('Select text to copy'); }
  };
  return <div className="ig-code">
    <div className="ig-code-bar"><span>{language}</span>
      {typeof value !== 'string' && <button type="button" onClick={() => setCompact(!compact)}
        title={compact ? 'Expand JSON' : 'Compact JSON'} aria-label={compact ? 'Expand JSON' : 'Compact JSON'}>
        {compact ? <ListTree size={16}/> : <ListCollapse size={16}/>}</button>}
      <button type="button" onClick={copy} aria-label={'Copy ' + label} aria-live="polite">
        {feedback === 'Copied' ? <Check size={15}/> : <Copy size={14}/>} {feedback || 'Copy'}
      </button>
    </div>
    <pre aria-label={label} tabIndex={0}><code>{typeof value === 'string' ? text : highlight(text)}</code></pre>
  </div>;
}

function ReplySamples({ payload }: { payload:Payload }) {
  const choices = Object.entries(responseExamples(payload));
  const [index, setIndex] = useState(0);
  if (!choices.length) return null;
  const [current, reply] = choices[index];
  return <section className="ig-replies">
    <h3>Response samples</h3>
    {choices.length > 1 && <div className="ig-picks" role="group" aria-label="Response sample">
      {choices.map(([name], i) => <button key={name} type="button" aria-pressed={index===i} onClick={() => setIndex(i)}>{name}</button>)}
    </div>}
    <CodeBlock key={current} value={reply} label="response"/>
  </section>;
}

export function CommandReference({ item, index, choose, onConnection }: {
  item: Command; index: number; choose: (index: number) => void; onConnection: () => void;
}) {
  const sample = item.examples[index];
  const event = !sample || sample.direction === 'receive';
  const channel = item.id === 'send_file' ? 'FF02' : 'FF01';
  const payload = sample?.payload;
  const kind = sampleKind(sample);
  const name = sample ? cmdOf(payload) : item.label;
  const fields = payload && typeof payload !== 'string' && !event ? Object.entries(payload) : [];
  return <div className="ig-command">
    <article className="ig-article">
      <div className="ig-kind"><span data-kind={kind}>{kind}</span><code>{name}</code></div>
      <h1>{item.title}</h1>
      <p className="ig-lead">{item.id === 'DI' ? 'Read the model, device ID and firmware version before enabling reader controls.' : item.contract}</p>
      {item.examples.length > 1 && <div role="group" aria-label="Request variant" className="ig-picks">
        {item.examples.map((example, i) => <button type="button" key={i} onClick={() => choose(i)}
          aria-pressed={index === i}>{sampleLabel(example)}</button>)}
      </div>}
      {sample && <button type="button" className="ig-jump ig-text-link" onClick={() => {
        const panel = document.getElementById('ig-samples');
        panel?.focus({preventScroll:true});
        panel?.scrollIntoView({block:'start'});
      }}>View samples <ChevronDown size={14}/></button>}
      <h2>Transport</h2>
      <dl className="ig-fields">
        <div><dt>Channel</dt><dd><button type="button" onClick={onConnection}>{channel} · {event ? 'Notify' : 'Write'}</button></dd></div>
        <div><dt>Encoding</dt><dd>{item.id === 'send_file' ? 'UTF-8 text' : item.id === 'tid_tags' ? 'NH binary → app events' :
          item.id === 'live_tags' ? 'JSON or NH binary' : 'UTF-8 JSON'}</dd></div>
      </dl>
      {fields.length>0 && <>
        <h2>Request fields</h2>
        <dl className="ig-fields">{fields.map(([field, val]) => <div key={field}>
          <dt><code>{field}</code><small>{typeof val}</small></dt>
          <dd>{field === 'cmd' ? <>Set to <code>{name}</code>.</> : fieldHints[field] ?? <>Example value <code>{String(val)}</code></>}</dd>
        </div>)}</dl>
      </>}
      {item.id === 'DI' && <><h2>Response fields</h2><dl className="ig-fields">
        {deviceFields.map(([key, text]) => <div key={key}><dt><code>{key}</code></dt><dd>{text}</dd></div>)}
      </dl></>}
      {item.id === 'GB' && <p className="ig-note">The example shows a subset of the battery fields. Use the level only with valid telemetry.</p>}
      {item.id === 'SCN' && <p className="ig-note">Check GCAP before using scan limits and GTID or GMIX before selecting advanced modes. Confirm idle status before the next scan.</p>}
      {item.category === 'write' && <p className="ig-note">Isolate the intended tag and verify the selected EPC before writing. Only use a tag you are authorized to change.</p>}
      {item.id === 'GSSTAT' && <p className="ig-note">If a command times out, reconnect and check the current state before sending it again. Firmware ble.3 prioritizes control replies during dense Live inventory.</p>}
    </article>
    <div className="ig-samples" tabIndex={-1} id="ig-samples" key={index}>
      {sample ? <>
        <details open>
          <summary><span className="ig-method" data-kind={kind}>{event ? 'RX' : 'TX'}</span>
            <code>{channel} / {name}</code><ChevronDown size={17}/></summary>
          <h3>{event ? 'Event sample' : 'Request sample'}</h3>
          <CodeBlock label={event ? 'event' : 'request'} value={payload} language={typeof payload === 'string' ? 'Text' : 'JSON'}/>
        </details>
        {!event && <ReplySamples payload={payload}/>}
        <p className="ig-caption"><Info size={15}/>Examples only. Copying a sample does not send it to the reader.</p>
      </> : <>
        <h3>{item.support}</h3><p>These events are received by the client. There is no request to send.</p>
        <button type="button" className="ig-text-link" onClick={onConnection}>View BLE connection</button>
      </>}
    </div>
  </div>;
}
