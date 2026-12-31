import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft, Bluetooth, BookOpen, Braces, ChevronDown, ChevronLeft, ChevronRight,
  Download, FileCode2, List, Printer, Radio, Search, Workflow, X,
} from 'lucide-react';
import { chapters, commands, groups, isCommand, matches, routeTopic, sampleLabel, topics, variantIndex, type Topic } from './reference';
import { CodeBlock, CommandReference } from './CommandReference';
import './guide.css';

const icons = [FileCode2, Bluetooth, Workflow, Braces, Radio];
const groupList = Object.entries(groups);
const groupFor = (t: Topic) => isCommand(t) ? t.category : '';
const manualURL = '/integration-manual';

// Reuse the offline chapters, but only render the article vocabulary.
// No external pages, embedded scripts, inline styles or raw HTML injection.
const allowed = new Set(['p','code','strong','ol','li','ul','div','details','summary','table','tbody','thead','tr','th','td','caption','br']);
function chapterContent(nodes: NodeListOf<ChildNode>, visit: (hash:string) => void): React.ReactNode {
  return Array.from(nodes, (node, i): React.ReactNode => {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent;
    if (!(node instanceof Element)) return null;
    const tag = node.localName;
    if (node.classList.contains('section-title')) return null;
    if (node.classList.contains('code-block')) {
      const label = node.querySelector('.code-head')!.textContent!;
      return <div key={i} className="ig-article-code">
        <CodeBlock label={label} value={node.querySelector('pre code')!.textContent!} language={label}/>
      </div>;
    }
    const children = chapterContent(node.childNodes, visit);
    if (tag === 'a') {
      const href = node.getAttribute('href') ?? '';
      if (href.startsWith('#')) return <button className="ig-text-link" key={i} onClick={() => visit(href.slice(1))}>{children}</button>;
      return <a key={i} href="/integration-manual/api-reference.json" download>{children}</a>;
    }
    if (!allowed.has(tag)) return null;
    const className = node.matches('.note') ? 'ig-note' : node.matches('.table-wrap') ? 'ig-table' :
      node.matches('.sr-only') ? 'sr-only' : undefined;
    return React.createElement(tag, { key:i, className, id: node.id || undefined }, tag === 'br' ? undefined : children);
  });
}

function GuideChapter({ topic, visit }: { topic: typeof chapters[number]; visit: (hash:string) => void }) {
  return <article className="ig-article ig-chapter">
    <h1>{topic.title}</h1>
    {chapterContent(topic.element.childNodes, visit)}
  </article>;
}

function IntegrationGuide({onClose}:{onClose:()=>void}) {
  const [topic, setTopic] = useState(routeTopic);
  const [variant, setVariant] = useState(() => variantIndex(topic, location.hash.slice(1)));
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState(() => groupFor(topic));
  const [drawer, setDrawer] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLElement>(null);
  const filtering = query.trim() !== '';
  const results = filtering ? topics.filter(t => matches(t, query)) : topics;
  const index = topics.indexOf(topic);
  const category = groupFor(topic);
  const choose = (next:Topic, index:number) => {
    const suffix = isCommand(next) && index > 0 ? '/' + sampleLabel(next.examples[index]).replaceAll(' ', '-') : '';
    window.history.replaceState(null, '', manualURL + '#' + next.id + suffix);
    setVariant(index);
  };
  const goTo = (next:Topic, updateUrl=true) => {
    if (updateUrl) choose(next, variantIndex(next,query.trim()));
    else setVariant(variantIndex(next,location.hash.slice(1)));
    setTopic(next);
    setGroup(groupFor(next));
    setDrawer(false);
    setQuery('');
    if (page.current) { page.current.scrollTop = 0; page.current.focus({preventScroll:true}); }
  };
  const jump = (hash:string) => {
    window.history.replaceState(null, '', manualURL + '#' + hash);
    goTo(routeTopic(),false);
  };
  useEffect(() => {
    const onHash = () => goTo(routeTopic(),false);
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key === 'Escape') {
        if (query) setQuery('');
        else if (drawer) setDrawer(false);
        else onClose();
      }
      if (event.key === '/' && !event.metaKey && !event.ctrlKey && !event.altKey && event.target !== search.current) {
        event.preventDefault();
        if (rail.current?.offsetWidth === 0) setDrawer(true);
        requestAnimationFrame(() => search.current?.focus());
      }
    };
    window.addEventListener('hashchange',onHash);
    window.addEventListener('keydown',onKey);
    return () => { window.removeEventListener('hashchange',onHash); window.removeEventListener('keydown',onKey); };
  },[drawer,query,onClose]);
  useEffect(() => {
    if (drawer) search.current?.focus();
    if (!filtering) rail.current?.querySelector('[aria-current="location"]')?.scrollIntoView?.({block:'nearest'});
  },[topic, drawer, filtering]);
  useEffect(() => {
    const anchor = document.getElementById(location.hash.slice(1));
    if (anchor && page.current?.contains(anchor)) {
      anchor.closest('details')?.setAttribute('open','');
      anchor.scrollIntoView?.({block:'nearest'});
    }
  }, [topic]);

  useEffect(() => {
    const closed = new Set<HTMLDetailsElement>();
    const expand = () => page.current?.querySelectorAll<HTMLDetailsElement>('details:not([open])').forEach(el => {
      closed.add(el);
      el.open = true;
    });
    const restore = () => {
      closed.forEach(el => { el.open = false; });
      closed.clear();
    };
    window.addEventListener('beforeprint', expand);
    window.addEventListener('afterprint', restore);
    return () => {
      window.removeEventListener('beforeprint', expand);
      window.removeEventListener('afterprint', restore);
    };
  }, []);
  const renderItem = (entry: Topic) => {
    const Icon = icons[chapters.findIndex(t => t.id === entry.id)] ?? BookOpen;
    return <button type="button" key={entry.id} aria-current={entry === topic ? 'location' : undefined}
      className="ig-entry" onClick={() => goTo(entry)}>
      {isCommand(entry) ? <span className="ig-chip" data-group={entry.category}>
        {entry.id === 'send_file' ? 'FF02' : entry.names[0].includes('_') ? 'RX' : entry.names[0]}</span> :
        <Icon size={16} aria-hidden="true"/>}
      <span>{entry.title}</span>
    </button>;
  };
  return <div className="integration-guide">
    <header className="ig-header">
      <button type="button" className="ig-back" aria-label="Back to controller" onClick={onClose}><ArrowLeft size={17}/><span>Back to controller</span></button>
      <button type="button" className="ig-menu" aria-expanded={drawer} aria-controls="ig-topics" onClick={() => setDrawer(!drawer)}>
        {drawer ? <X size={17}/> : <List size={17}/>} Topics
      </button>
      <div className="ig-crumb">NHR10-C <ChevronRight size={14}/>{isCommand(topic) ? groups[category as keyof typeof groups] : 'SDK guide'}</div>
      <div className="ig-actions">
        <button type="button" aria-label="Print topic" title="Print topic" onClick={() => window.print()}><Printer size={16}/></button>
        <a href="/integration-manual/api-reference.json" download aria-label="Download API JSON" title="Download API JSON"><Braces size={16}/><span>API JSON</span></a>
        <a href="/integration-manual.zip" download aria-label="Download offline guide" title="Download offline guide"><Download size={16}/><span>Offline guide</span></a>
      </div>
    </header>
    <div className="ig-body" data-drawer={drawer || undefined}>
      <nav ref={rail} id="ig-topics" className="ig-rail" aria-label="Guide topics">
        <div className="ig-search"><div>
          <Search size={16} aria-hidden="true"/>
          <input ref={search} type="search" placeholder="Search guide" aria-label="Search guide" value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && filtering && results.length) {
                goTo(results.find(t => isCommand(t) && t.names.some(n => n.toLowerCase() === query.trim().toLowerCase())) ?? results[0]);
              }
            }}/>
          {query ? <button type="button" aria-label="Clear search" onClick={() => {setQuery(''); search.current?.focus();}}><X size={16}/></button> : <kbd>/</kbd>}
        </div></div>
        <div className="ig-links">
          {filtering ? <>
            <p className="ig-kicker" role="status">{results.length ? results.length + (results.length === 1 ? ' result' : ' results') : 'No matching topics'}</p>
            {results.map(renderItem)}
          </> : <>
            <p className="ig-kicker">Getting started</p>
            {chapters.map(renderItem)}
            <p className="ig-kicker">BLE commands</p>
            {groupList.map(([id, title]) => <div key={id}>
              <button type="button" className="ig-section" aria-expanded={group === id} aria-controls={'ig-' + id}
                onClick={() => setGroup(group === id ? '' : id)}>
                {title}<ChevronDown size={15}/></button>
              <div id={'ig-' + id} hidden={group !== id}>{commands.filter(t => t.category === id).map(renderItem)}</div>
            </div>)}
          </>}
        </div>
      </nav>
      <div ref={page} className="ig-page" tabIndex={-1}>
        {isCommand(topic) ? <CommandReference key={topic.id} item={topic} index={variant} choose={i => choose(topic,i)} onConnection={() => jump('connection')}/> :
          <GuideChapter key={topic.id} topic={topic} visit={jump}/>}
        <footer className="ig-pager">
          {index>0 && <button type="button" onClick={() => goTo(topics[index-1])}><ChevronLeft size={15}/>{topics[index-1].title}</button>}
          {index+1<topics.length && <button type="button" className="ig-next" onClick={() => goTo(topics[index+1])}>{topics[index+1].title}<ChevronRight size={15}/></button>}
        </footer>
      </div>
    </div>
  </div>;
}

export default React.memo(IntegrationGuide);
