import type { Gen2Controller } from '../../hooks/useGen2';
import { canInventory, type ScanMode, type Wire } from '../../utils/gen2';
import React, { useEffect, useRef, useState } from 'react';
import { BookOpen, ChevronDown, Upload } from 'lucide-react';
import type { FirmwareUpdate } from '../../hooks/useFirmwareUpdate';
import type { ScanExclusions } from '../../hooks/useScanLogic';
import { FirmwareUpgradeTab } from './FirmwareUpgradeTab';
import { useNotifications } from '../../hooks/useNotifications';
import { SettingsActivity } from '../../hooks/useSettingsActions';
import { SettingsRequest } from '../../utils/settingsProtocol';
import { Notification } from '../ui/Notification';
import { Button } from '../ui/Button';
import { TopBar } from './TopBar';
import { Gen2Tab } from './Gen2Tab';
import { ScannerTab } from './ScannerTab';
import { LocateTab } from './LocateTab';
import { OperationsTab } from './OperationsTab';
import { SettingsTab } from './SettingsTab';
import { DebugTab } from './DebugTab';
import { HistoryTab } from './HistoryTab';
import { BatchSaveInfo, Settings, ConnectionStatus, Tag, LogEntry, ScanStats, FileTransferStatus, LocateSignalState } from '../../types';

const IntegrationGuide = React.lazy(() => import('../guide/IntegrationGuide'));
const onGuideRoute = () => /^\/integration-manual(?:\/index\.html|\/)?$/.test(window.location.pathname);

interface DashboardLayoutProps {
  gen2?: Gen2Controller;
  firmware?: FirmwareUpdate;
  status: ConnectionStatus;
  settings: Settings;
  tags: Tag[];
  scanStats: ScanStats;
  scanExclusions: ScanExclusions;
  logs: LogEntry[];
  commandPending: boolean;
  settingsActivity: SettingsActivity | null;
  onSettingsAction: (request: SettingsRequest) => void | Promise<void>;
  isScanning: boolean;
  scanStartedAt: number | null;
  scanStoppedAt: number | null;
  removeStaleTags: boolean;
  staleRemoveMs: number;
  onChangeRemoveStaleTags: (enabled: boolean) => void;
  onChangeStaleRemoveMs: (value: number) => void;
  onConnect: () => void;
  onDisconnect: () => void;
  activeScanType: 'interactive' | 'batch' | null;
  onStartScan: (options?: Wire) => void;
  onStopScan: () => void;
  onStartBatch: (options?: Wire) => void;
  onStopBatch: () => void;
  onClearTags: () => void;
  onLocate: (epc: string) => void;
  onStopLocate: () => void;
  targetRssi: number | null;
  locateSignalState: LocateSignalState;
  isLocating: boolean;
  onWriteEpc: (targetEpc: string, newEpc: string, password?: string) => void;
  onWriteData: (epc: string, mem: number, ptr: number, data: string, password?: string) => void;
  writeStatus: 'idle' | 'pending' | 'success' | 'error';
  writeMessage: string;
  onUpdateSettings: (key: keyof Settings, value: any) => void;
  onSaveSetting: (key: string, value: any) => void;
  onFetchHistory: () => void;
  onDownloadJson: () => void;
  onDownloadCsv: () => void;
  onDownloadTxt: () => void;
  onShare: () => void;
  onClearFileData: () => void;
  historyData: any[];
  isBatchSaving: boolean;
  batchSaveInfo: BatchSaveInfo;
  onDownloadLogs: () => void;
  onClearLogs: () => void;
  isFileTransferring: boolean;
  transferProgress: number;
  transferStatus: FileTransferStatus;
  onApplyPreset: (mode: 'standard' | 'quick' | 'deep') => void;
  onShowPopup: (content: string, time: number, beep: boolean) => void;
}

export const DashboardLayout: React.FC<DashboardLayoutProps> = (props) => {
  const [guideOpen, setGuideOpen] = useState(onGuideRoute);
  const [activeTab, setActiveTab] = useState<number>(1);
  const [expanded, setExpanded] = useState(false);
  const [scanMode, setScanMode] = useState<ScanMode>('epc');
  useEffect(() => { setScanMode('epc'); }, [props.status, props.settings.deviceCanonicalId]);
  // A physical trigger or an offline Batch may start while a timed result is visible.
  const deviceInventory = props.isScanning || props.isBatchSaving;
  useEffect(() => { if (deviceInventory) setScanMode('epc'); }, [deviceInventory]);
  const visibleMode = !deviceInventory && props.status === 'connected' && canInventory(scanMode, props.gen2?.caps)
    ? scanMode : 'epc';
  useEffect(() => {
    if (props.gen2?.stage === 'idle' && !canInventory(scanMode, props.gen2.caps)) setScanMode('epc');
  }, [props.gen2?.caps, props.gen2?.stage, scanMode]);
  const scanTab = activeTab === 1;
  const canExpand = scanTab && props.status === 'connected';
  const tableFocus = !guideOpen && canExpand && expanded;
  const firmwareVersion = props.status === 'connected' ? props.settings.version?.trim() || 'N/A' : 'N/A';

  useEffect(() => {
    setExpanded(false);
  }, [activeTab, props.status, props.settings.deviceCanonicalId]);

  useEffect(() => {
    if (!tableFocus) return;
    const exit = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) setExpanded(false);
    };
    window.addEventListener('keydown', exit);
    return () => window.removeEventListener('keydown', exit);
  }, [tableFocus]);

  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const { notice, dismiss } = useNotifications(props.logs);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [locateEpc, setLocateEpc] = useState<string>('');

  const tabs = [
    { id: 1, label: 'Scan tags' },
    { id: 2, label: 'Find a tag' },
    { id: 3, label: 'Write EPC' },
    { id: 6, label: 'Saved data' },
  ];
  const moreTabs = [
    ...(props.gen2 ? [{ id: 8, label: 'Read memory' }] : []),
    { id: 7, label: 'Upgrade firmware' },
    { id: 4, label: 'Device settings' },
    { id: 5, label: 'Diagnostics' },
  ];
  const updating = props.firmware?.state.active ?? false;
  // The guide overlays the current workspace. Keep the reader, tab and drafts mounted.
  const closeGuide = React.useCallback(() => {
    if (onGuideRoute()) window.history.replaceState(null, '', '/');
    setGuideOpen(false);
  }, []);
  const openGuide = () => {
    if (updating) return;
    if (!onGuideRoute()) window.history.pushState(null, '', '/integration-manual');
    setGuideOpen(true);
    setMobileMoreOpen(false);
  };
  useEffect(() => {
    const syncRoute = () => {
      if (updating) closeGuide();
      else setGuideOpen(onGuideRoute());
      setMobileMoreOpen(false);
    };
    if (updating) { syncRoute(); setActiveTab(7); }
    window.addEventListener('popstate', syncRoute);
    return () => window.removeEventListener('popstate', syncRoute);
  }, [updating, closeGuide]);
  useEffect(() => {
    document.title = guideOpen ? 'Integration guide | NHR CONTROLLER' : 'NHR CONTROLLER';
  }, [guideOpen]);
  const engineeringTabs = moreTabs.filter(tab => tab.id !== 7);
  const isMoreTabActive = guideOpen || moreTabs.some(tab => tab.id === activeTab);
  const mainRef = useRef<HTMLElement>(null);
  useEffect(() => { mainRef.current?.focus({ preventScroll: true }); }, [activeTab, guideOpen]);
  const fcc = props.status === 'connected' && /^nhr10-c-fct\.a01\.v\d{2}$/.test(props.settings.version ?? '');
  const lab = fcc && props.settings.fccMode !== 'NORMAL';
  const readerBusy = Boolean(props.gen2 && props.gen2.stage !== 'idle');
  const deviceBusy = lab || updating || readerBusy || props.commandPending || props.writeStatus === 'pending' || props.settingsActivity !== null;
  const operationActive = props.isScanning || props.isLocating || props.isBatchSaving || deviceBusy;
  const operationLabel = lab ? 'FCC LAB · Reader controls locked. Exit LAB in the Windows console.' : props.settingsActivity ? `${props.settingsActivity.phase} ${props.settingsActivity.title}…` : props.commandPending ? 'Waiting for device command…' : props.writeStatus === 'pending' ? 'Waiting for write confirmation…' : props.isBatchSaving ? 'Saving batch data on device…' : props.isFileTransferring ? 'Downloading saved data…' : props.isLocating ? 'Finding a tag' : props.isScanning ? (props.activeScanType === 'batch' ? 'Batch active' : 'Scanning') : props.status === 'connected' ? (fcc ? 'NORMAL · US band · 24 dBm maximum' : 'Device ready') : props.status === 'connecting' ? 'Connecting to the reader…' : 'Connect your reader to begin';
  const showStop = (props.isLocating && (guideOpen || activeTab !== 2)) ||
    (props.isScanning && (guideOpen || activeTab !== 1));

  // Leave cross-tab stops and lab restrictions in their own bar.
  const showActivityBar = guideOpen ? operationActive || props.isFileTransferring : !scanTab || showStop || lab || updating;
  const activity = updating ? 'Firmware update in progress · Device controls paused'
    : props.gen2?.stage && props.gen2.stage !== 'idle' ? ({
        checking: 'Checking reader…', reading: 'Reading memory…', starting: 'Starting scan…', scanning: 'Scanning',
        stopping: 'Stopping scan…', restoring: 'Checking EPC mode…', blocked: 'Reader needs attention',
      })[props.gen2.stage] : operationLabel;

  const selectTab = (tabId: number) => {
    if (updating && tabId !== 7) return;
    if (guideOpen) closeGuide();
    setActiveTab(tabId);
    setAdvancedOpen(engineeringTabs.some(tab => tab.id === tabId));
    setMobileMoreOpen(false);
  };

  const guideButton = (
    <button type="button" disabled={updating} onClick={openGuide} aria-current={guideOpen ? 'page' : undefined}
      className="nav-item disabled:opacity-45"><BookOpen size={17} aria-hidden="true" />Integration guide</button>
  );

  return (
    <div className="app-space flex flex-col h-[100dvh] overflow-hidden" data-table-focus={tableFocus || undefined}>
      {/* Top Bar */}
      <TopBar
        status={props.status}
        settings={props.settings}
        onConnect={props.onConnect}
        onDisconnect={props.onDisconnect}
      />

      <div className="flex flex-1 flex-col lg:flex-row overflow-hidden relative min-h-0">
        <a href="#main-content" className="skip-link">Skip to controls</a>
        <aside className="workspace-dock relative z-20 lg:overflow-y-auto order-2 shrink-0 border-t border-slate-200 bg-white lg:order-1 lg:flex lg:w-[218px] lg:flex-col lg:border-r lg:border-t-0">
          <nav aria-label="Main navigation" className="flex justify-around px-1 py-1 lg:block lg:space-y-1 lg:px-3 lg:pt-5" style={{ paddingBottom: 'max(4px, env(safe-area-inset-bottom))' }}>
            {tabs.map((tab, index) => (
              <button key={tab.id} disabled={updating} onClick={() => selectTab(tab.id)} aria-current={!guideOpen && activeTab === tab.id ? 'page' : undefined} className="nav-item !w-auto !flex-1 !justify-center !px-2 disabled:opacity-45 lg:!w-full lg:!justify-start lg:!px-3">
                <span aria-hidden="true" className="nav-number hidden lg:block">0{index + 1}</span><span>{tab.label}</span>
              </button>
            ))}
            <button className="nav-item !w-auto !flex-1 !justify-center !px-2 lg:!hidden" onClick={() => setMobileMoreOpen(!mobileMoreOpen)} aria-expanded={mobileMoreOpen} aria-controls="mobile-tools" aria-current={isMoreTabActive ? 'page' : undefined}>More</button>
          </nav>
          {mobileMoreOpen && <nav id="mobile-tools" aria-label="Engineering tools" className="absolute bottom-full right-3 mb-2 w-56 rounded-xl border border-slate-200 bg-white p-2 shadow-lg lg:hidden">
            {moreTabs.map(tab => <button key={tab.id} disabled={updating && tab.id !== 7} className="nav-item disabled:opacity-45" aria-current={!guideOpen && activeTab === tab.id ? 'page' : undefined} onClick={() => selectTab(tab.id)}>{tab.label}</button>)}
            {guideButton}
          </nav>}
          <div className="mt-8 hidden border-t border-slate-100 px-3 pt-4 lg:block">
            <button className="nav-item mb-2" aria-current={!guideOpen && activeTab === 7 ? 'page' : undefined} onClick={() => selectTab(7)}><Upload size={16} />Upgrade firmware</button>
            {guideButton}
            <button className="nav-item justify-between" onClick={() => setAdvancedOpen(!advancedOpen)} aria-expanded={advancedOpen} aria-controls="advanced-navigation">Advanced<ChevronDown size={15} className={advancedOpen ? 'rotate-180' : ''} /></button>
            {advancedOpen && <nav id="advanced-navigation" aria-label="Engineering tools">
              {engineeringTabs.map(tab => <button key={tab.id} disabled={updating} className="nav-item pl-6 disabled:opacity-45" aria-current={!guideOpen && activeTab === tab.id ? 'page' : undefined} onClick={() => selectTab(tab.id)}>{tab.label}</button>)}
            </nav>}
          </div>
          <div className="mt-auto hidden px-5 py-6 lg:block">
            <p className="text-sm font-semibold text-slate-500">Nextwaves Scanner</p>
            <p className="mt-1 break-words text-xs text-slate-400">Firmware: {firmwareVersion}</p>
          </div>
        </aside>
        <div className="order-1 flex min-h-0 min-w-0 flex-1 flex-col lg:order-2">
          {showActivityBar && <div className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 text-xs text-slate-500 sm:px-6 sm:text-sm" aria-label="Device activity">
            <span role="status" className={`min-w-0 line-clamp-2 ${operationActive || props.isFileTransferring ? 'text-blue-700' : ''}`}>{activity}</span>
            {props.gen2?.stage === 'scanning' ? (
              <Button size="sm" variant="danger" onClick={props.gen2.stop}>Stop scan</Button>
            ) : (
              <Button className={`w-[112px] shrink-0 !px-2 ${showStop ? '' : 'invisible'}`} variant="outline" size="sm" disabled={!showStop || props.isBatchSaving || deviceBusy} tabIndex={showStop ? 0 : -1} aria-hidden={!showStop} onClick={props.isLocating ? props.onStopLocate : props.activeScanType === 'batch' ? props.onStopBatch : props.onStopScan}>Stop {props.isLocating ? 'finding' : 'scan'}</Button>
            )}
          </div>}
          <main id="main-content" ref={mainRef} tabIndex={-1} className="relative min-h-0 min-w-0 flex-1 overflow-hidden outline-none">
          {guideOpen && (
            <React.Suspense fallback={<div role="status" className="p-6">Loading integration guide…</div>}>
              <IntegrationGuide onClose={closeGuide} />
            </React.Suspense>
          )}
          <div hidden={guideOpen} className="h-full min-w-0">
          {activeTab === 8 && props.gen2 && <Gen2Tab reader={props.gen2} tags={props.tags} connected={props.status === 'connected'} version={props.settings.version} locked={operationActive || props.isFileTransferring} />}
          {activeTab === 7 && props.firmware && <FirmwareUpgradeTab firmware={props.firmware} status={props.status} settings={props.settings} operationBusy={props.isScanning || props.isLocating || props.isBatchSaving || props.isFileTransferring || props.commandPending || props.writeStatus === 'pending' || props.settingsActivity !== null} onConnect={props.onConnect} />}
          {scanTab && (
            <ScannerTab
              activity={!showActivityBar && props.status === 'connected' ? activity : undefined}
              tableFocus={tableFocus}
              onToggleFocus={canExpand ? () => {
                setMobileMoreOpen(false);
                setExpanded(current => !current);
              } : undefined}
              isScanning={props.isScanning}
              activeScanType={props.activeScanType}
              scanStartedAt={props.scanStartedAt}
              scanStoppedAt={props.scanStoppedAt}
              removeStaleTags={props.removeStaleTags}
              staleRemoveMs={props.staleRemoveMs}
              onChangeRemoveStaleTags={props.onChangeRemoveStaleTags}
              onChangeStaleRemoveMs={props.onChangeStaleRemoveMs}
              gen2={props.gen2}
              mode={visibleMode}
              onChangeMode={setScanMode}
              settings={props.settings}
              onOpenSettings={() => selectTab(4)}
              onStartScan={props.onStartScan}
              onStopScan={props.onStopScan}
              onStartBatch={props.onStartBatch}
              onStopBatch={props.onStopBatch}
              onClear={props.onClearTags}
              tags={props.tags}
              stats={props.scanStats}
              onApplyPreset={props.onApplyPreset}
              onChooseTag={(epc) => { setLocateEpc(epc); selectTab(2); }}
              onOpenStorage={() => selectTab(6)}
              isBusy={props.isLocating || props.isFileTransferring || deviceBusy}
              isBatchSaving={props.isBatchSaving}
              isConnected={props.status === 'connected'}
              batchSaveInfo={props.batchSaveInfo}
              exclusions={props.scanExclusions}
            />
          )}

          {activeTab === 2 && (
            <LocateTab
              onLocate={props.onLocate}
              onStopLocate={props.onStopLocate}
              isBusy={props.isScanning || props.isBatchSaving || props.isFileTransferring || deviceBusy}
              tags={props.tags}
              targetRssi={props.targetRssi}
              signalState={props.locateSignalState}
              isLocating={props.isLocating}
              targetEpc={locateEpc}
              setTargetEpc={setLocateEpc}
              isConnected={props.status === 'connected'}
            />
          )}

          {activeTab === 3 && (
            <OperationsTab
              tags={props.tags}
              isBusy={operationActive || props.isFileTransferring}
              onWriteEpc={props.onWriteEpc}
              onWriteData={props.onWriteData}
              writeStatus={props.writeStatus}
              isConnected={props.status === 'connected'}
            />
          )}

          {activeTab === 6 && (
            <HistoryTab
              isBusy={props.isScanning || props.isLocating || deviceBusy}
              onFetchHistory={props.onFetchHistory}
              onDownloadJson={props.onDownloadJson}
              onDownloadCsv={props.onDownloadCsv}
              onDownloadTxt={props.onDownloadTxt}
              onShare={props.onShare}
              onClearFileData={props.onClearFileData}
              historyData={props.historyData}
              isFileTransferring={props.isFileTransferring}
              transferProgress={props.transferProgress}
              transferStatus={props.transferStatus}
              isBatchSaving={props.isBatchSaving}
              batchSaveInfo={props.batchSaveInfo}
              isConnected={props.status === 'connected'}
              onConnect={props.onConnect}
            />
          )}

          {activeTab === 4 && (
            <SettingsTab
              isBusy={props.isScanning || props.isLocating || props.isBatchSaving || props.commandPending || props.writeStatus === 'pending' || props.isFileTransferring}
              activity={props.settingsActivity}
              onAction={props.onSettingsAction}
              settings={props.settings}
              isConnected={props.status === 'connected'}
            />
          )}

          {activeTab === 5 && (
            <DebugTab
              settings={props.settings}
              status={props.status}
              onConnect={props.onConnect}
              onShowPopup={props.onShowPopup}
              isBusy={operationActive || props.isFileTransferring}
              logs={props.logs}
              onDownloadHistory={props.onDownloadLogs}
              onClearLogs={props.onClearLogs}
              isFileTransferring={props.isFileTransferring}
              transferProgress={props.transferProgress}
            />
          )}
          </div>
          </main>
        </div>
        <Notification notice={notice} onDismiss={dismiss} />
      </div>
    </div>
  );
};
