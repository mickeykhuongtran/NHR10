import { presets, profileById, profileDetails, profileName, rfProfiles } from '../../utils/rfProfiles';
import { bands, isBand, lastChannel, supportsNative, vnGrid } from '../../utils/gen2';
import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button } from '../ui/Button';
import { RegionBandSelection, Settings as SettingsType } from '../../types';
import { SettingsActivity } from '../../hooks/useSettingsActions';
import { SettingsRequest } from '../../utils/settingsProtocol';
import { PageHeader } from './PageHeader';
import { BLE_DEVICE_NAME_MAX_BYTES, validateBleDeviceName } from '../../utils/deviceName';

interface SettingsTabProps {
  isConnected: boolean;
  isBusy: boolean;
  settings: SettingsType;
  activity: SettingsActivity | null;
  onAction: (request: SettingsRequest) => void | Promise<void>;
}

const DWELL_OPTIONS = Array.from({ length: 256 }, (_, index) => index);
const INTERVAL_OPTIONS = Array.from({ length: 256 }, (_, index) => index * 10);
const APPEND_OPTIONS = Array.from({ length: 256 }, (_, index) => index);
const Q_OPTIONS = Array.from({ length: 16 }, (_, index) => index);
const SESSION_OPTIONS = [0, 1, 2, 3, 255];
const REGION_OPTIONS: Array<{ label: string; value: RegionBandSelection }> = [
  { label: 'US', value: 'US' },
  { label: 'ETSI', value: 'ETSI' },
  { label: 'VN', value: 'VN' },
  { label: 'JP', value: 'JP' },
  { label: 'KOR', value: 'KOR' },
  { label: 'Custom', value: 'Custom' },
];
const ALL_REGIONS = [
  ...REGION_OPTIONS.slice(0, -1),
  ...Object.keys(bands).filter(isBand).filter(value => !REGION_OPTIONS.some(o => o.value === value))
    .map(value => ({ label: value.replace('_',' '), value })),
  REGION_OPTIONS[REGION_OPTIONS.length - 1],
];
const ProfileSelect = ({ value, onChange, combined = false, fcc = false }: {
  value: number; onChange: (id: number) => void; combined?: boolean; fcc?: boolean;
}) => {
  const choices = fcc ? rfProfiles.filter(p => presets.some(item => item.id === p.id)) : rfProfiles;
  const current = choices.find(p => p.id === value);
  return <div className="profile-select">
    <div className="profile-choice">
      <select id={combined ? 'combined-profile' : 'setting-profile'}
        aria-label={combined ? 'Combined link profile' : 'RF link profile'}
        value={value} onChange={e => onChange(Number(e.target.value))} className={FIELD_CLASS}>
        {!current && <option disabled value={value}>Unrecognized readback ({value})</option>}
        {choices.map(p => <option key={p.id} value={p.id}>{profileName(p.id)} · {profileDetails(p.id)}</option>)}
      </select>
      {current && <span aria-hidden="true">{profileName(current.id)}</span>}
    </div>
    {current && <dl className="profile-specs" aria-label="Selected profile parameters">
      <div><dt title="Backscatter link frequency">BLF</dt><dd>{current.blf} kHz</dd></div>
      <div><dt>Encoding</dt><dd>{current.encoding}</dd></div>
      <div><dt title="Reader-to-tag reference interval">Tari</dt><dd>{current.tari} µs</dd></div>
    </dl>}
  </div>;
};
const DWELL_SELECT_OPTIONS = DWELL_OPTIONS.map((item) => ({ label: String(item), value: item }));
const INTERVAL_SELECT_OPTIONS = INTERVAL_OPTIONS.map((item) => ({ label: `${item} ms`, value: item }));
const APPEND_SELECT_OPTIONS = APPEND_OPTIONS.map((item) => ({ label: String(item), value: item }));
const Q_SELECT_OPTIONS = Q_OPTIONS.map((item) => ({ label: String(item), value: item }));
const SESSION_SELECT_OPTIONS = SESSION_OPTIONS.map((item) => ({ label: item === 255 ? 'Auto' : `S${item}`, value: item }));
const FIELD_CLASS = 'h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 focus:border-blue-500';
const COMPACT_BUTTON_CLASS = 'h-10 text-sm';
const REGION_MIN_KHZ = 840000;
const REGION_MAX_KHZ = 960000;
const VN_REGION_DEFAULT = { startKHz: 918500, count: 9, space125KHz: 4 };
const clampNumber = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const normalizeProfileValue = (value: unknown, fallback = 53) => {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};
const normalizeRegionNumber = (value: unknown, fallback: number) => {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? Math.round(parsed) : fallback;
};
const isVnDefaultRegion = (regionBand?: SettingsType['regionBand']) => (
  regionBand?.startKHz === VN_REGION_DEFAULT.startKHz &&
  regionBand?.count === VN_REGION_DEFAULT.count &&
  regionBand?.space125KHz === VN_REGION_DEFAULT.space125KHz
);
const normalizeRegionSelection = (regionBand?: SettingsType['regionBand']): RegionBandSelection => {
  const val = String(regionBand?.val ?? '').toUpperCase();

  if (regionBand?.mode === 'custom') {
    return val === 'VN' && isVnDefaultRegion(regionBand) ? 'VN' : 'Custom';
  }

  return isBand(val)
    ? val as RegionBandSelection
    : 'US';
};
const formatFrequencyMHz = (khz: number | undefined) => (
  typeof khz === 'number' && Number.isFinite(khz) ? `${(khz / 1000).toFixed(3)} MHz` : '--'
);
type SelectFieldId = 'q' | 'session' | 'interval' | 'dwell' | 'append';
type SelectOption = { label: string; value: number };
type SettingsAction = () => void | Promise<void>;

// Keep the component identity stable across telemetry and pending-state renders.
const ActionRow = ({ id, onGet, onSet, setDisabled = false, activity, locked }: {
  id: string; onGet: SettingsAction; onSet: SettingsAction; setDisabled?: boolean;
  activity: SettingsActivity | null; locked: boolean;
}) => {
  const pending = activity !== null;
  const active = activity?.id === id;
  const invoke = (action: SettingsAction) => { if (!locked && !pending) void action(); };
  return <div className="mt-3">
    <div className="grid grid-cols-2 gap-2">
      <Button onClick={() => invoke(onGet)} disabled={locked} aria-disabled={locked || pending} aria-busy={active && activity.mode === 'read'} variant="secondary" size="sm" className={COMPACT_BUTTON_CLASS}>Read</Button>
      <Button onClick={() => { if (!setDisabled) invoke(onSet); }} disabled={locked || setDisabled} aria-disabled={locked || pending || setDisabled} aria-busy={active && activity.mode === 'apply'} variant="primary" size="sm" className={COMPACT_BUTTON_CLASS}>Apply</Button>
    </div>
    <p className="mt-2 h-5 text-xs text-blue-700" role="status">{active ? activity.phase + '…' : ''}</p>
  </div>;
};

const ACTIVE_CARD_STYLE: React.CSSProperties = { borderColor: '#93b4fa' };

const SettingsCard = ({
  actionId,
  activeActionKey,
  children,
  className = '',
  subtitle,
  title,
}: {
  actionId?: string;
  activeActionKey?: string | null;
  children: React.ReactNode;
  className?: string;
  subtitle?: string;
  title: string;
}) => {
  const isActive = actionId ? activeActionKey?.startsWith(`${actionId}:`) : false;

  return (
    <section
      aria-label={title}
      className={`soft-glass rounded-xl p-5 transition-colors  ${className}`}
      style={isActive ? ACTIVE_CARD_STYLE : undefined}
    >
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-700">{title}</h3>
          {subtitle && <p className="mt-0.5 text-xs font-normal text-[#64748b]">{subtitle}</p>}
        </div>
      </div>
      {children}
    </section>
  );
};

const FieldLabel = ({ children }: { children: React.ReactNode }) => (
  <label htmlFor={'setting-' + String(children).toLowerCase().replace(/[^a-z0-9]+/g, '-')} className="mb-1 block text-sm font-medium text-[#64748b]">{children}</label>
);

const SelectField = ({ id, onChange, options, value }: {
  id: SelectFieldId; onChange: (value: number) => void; options: SelectOption[]; value: number;
}) => <select id={'setting-' + id} aria-label={id} className={FIELD_CLASS} value={value} onChange={event => onChange(Number(event.target.value))}>
  {!options.some(option => option.value === value) && <option value={value}>{value} (device value)</option>}
  {options.map(option => <option value={option.value} key={option.value}>{option.label}</option>)}
</select>;
const RegionSelectField = ({ value, onChange, extended }: {
  extended: boolean;
  value: RegionBandSelection; onChange: (value: RegionBandSelection) => void;
}) => <select id="setting-region" className={FIELD_CLASS} value={value} onChange={event => onChange(event.target.value as RegionBandSelection)}>
  {(extended ? ALL_REGIONS : REGION_OPTIONS).map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
</select>;

export const SettingsTab = React.memo(function SettingsTab({ isConnected, isBusy, settings, activity, onAction }: SettingsTabProps) {
  const a01 = settings.fccMode === 'NORMAL' || settings.fccMode === 'LAB';
  const extended = !a01 && supportsNative(settings.version);
  const type113 = settings.moduleVersion === '2.8' && settings.moduleType === 113;
  const safeCustom = extended && (type113 || settings.moduleType === undefined);
  const grid = safeCustom ? {startKHz:918750, count:8, space125KHz:4} : VN_REGION_DEFAULT;
  const maximumPower = a01 ? 24 : 30;
  const [power, setPower] = useState(settings.power);
  const [deviceName, setDeviceName] = useState(settings.deviceName);
  const [profile, setProfile] = useState(() => normalizeProfileValue(settings.linkProfile));
  const profileKnown = a01 ? presets.some(p => p.id === profile) : Boolean(profileById(profile));
  const [qValue, setQValue] = useState(settings.qValue);
  const [session, setSession] = useState(settings.session);
  const [queryInterval, setQueryInterval] = useState(settings.scanParams?.interval || 0);
  const [dwell, setDwell] = useState(settings.scanParams?.dwell || 0);
  const [append, setAppend] = useState(settings.scanParams?.append || 0);
  const [target,setTarget] = useState(settings.target ?? 0);
  useEffect(() => setTarget(settings.target ?? 0), [settings.target, settings.syncRevision?.qSession]);
  const [tagFocus, setTagFocus] = useState(settings.tagFocus);
  const [regionSelection, setRegionSelection] = useState<RegionBandSelection>(() => normalizeRegionSelection(settings.regionBand));
  const [customStartKHz, setCustomStartKHz] = useState(() => normalizeRegionNumber(settings.regionBand?.startKHz, grid.startKHz));
  const [customCount, setCustomCount] = useState(() => normalizeRegionNumber(settings.regionBand?.count, grid.count));
  const [customSpace, setCustomSpace] = useState(() => normalizeRegionNumber(settings.regionBand?.space125KHz, grid.space125KHz));
  const [saveRegion, setSaveRegion] = useState(settings.regionBand?.save ?? !extended);
  const [range, setRange] = useState(false);
  const [first, setFirst] = useState('0');
  const [last, setLast] = useState('0');
  const lastIndex = regionSelection === 'Custom' ? 0 : lastChannel(regionSelection, type113);
  const invalidRange = extended && range && regionSelection !== 'Custom' &&
    (!/^\d+$/.test(first) || !/^\d+$/.test(last) || Number(first) > Number(last) || Number(last) > lastIndex);
  const activeActionKey = activity ? activity.id + ':' + activity.mode : null;
  const actionRowProps = { activity, locked: !isConnected || isBusy };
  const [confirmSave, setConfirmSave] = useState(false);
  const powerSyncRevision = settings.syncRevision?.power ?? 0;
  const deviceNameSyncRevision = settings.syncRevision?.deviceName ?? 0;
  const profileSyncRevision = settings.syncRevision?.linkProfile ?? 0;
  const qSessionSyncRevision = settings.syncRevision?.qSession ?? 0;
  const queryParamsSyncRevision = settings.syncRevision?.queryParams ?? 0;
  const tagFocusSyncRevision = settings.syncRevision?.tagFocus ?? 0;
  const regionBandSyncRevision = settings.syncRevision?.regionBand ?? 0;

  useEffect(() => {
    setPower(settings.power);
  }, [settings.power, powerSyncRevision]);

  useEffect(() => {
    setDeviceName(settings.deviceName);
  }, [deviceNameSyncRevision, settings.deviceName]);

  useEffect(() => {
    setProfile(normalizeProfileValue(settings.linkProfile));
  }, [settings.linkProfile, profileSyncRevision]);

  useEffect(() => {
    setQValue(settings.qValue);
  }, [settings.qValue, qSessionSyncRevision]);

  useEffect(() => {
    setSession(settings.session);
  }, [settings.session, qSessionSyncRevision]);

  useEffect(() => {
    setTagFocus(settings.tagFocus);
  }, [settings.tagFocus, tagFocusSyncRevision]);

  useEffect(() => {
    setRegionSelection(normalizeRegionSelection(settings.regionBand));
    setRange(extended && settings.regionBand?.mode === 'native');
    setFirst(String(settings.regionBand?.min ?? 0));
    setLast(String(settings.regionBand?.max ?? 0));
    setCustomStartKHz(normalizeRegionNumber(settings.regionBand?.startKHz, grid.startKHz));
    setCustomCount(normalizeRegionNumber(settings.regionBand?.count, grid.count));
    setCustomSpace(normalizeRegionNumber(settings.regionBand?.space125KHz, grid.space125KHz));
    if (typeof settings.regionBand?.save === 'boolean') {
      setSaveRegion(settings.regionBand.save);
    }
  }, [regionBandSyncRevision, settings.regionBand, safeCustom, extended]);
  useEffect(() => { setSaveRegion(settings.regionBand?.save ?? !extended); }, [settings.deviceCanonicalId, extended]);

  useEffect(() => {
    if (!settings.scanParams) return;

    setQueryInterval(settings.scanParams.interval);
    setDwell(settings.scanParams.dwell);
    setAppend(settings.scanParams.append || 0);
  }, [queryParamsSyncRevision, settings.scanParams?.append, settings.scanParams?.dwell, settings.scanParams?.interval]);

  useEffect(() => {
    if (!isConnected || isBusy) setConfirmSave(false);
  }, [isConnected, isBusy]);

  const handleGetPower = () => onAction({ id: 'power', mode: 'read' });
  const handleSetPower = () => onAction({ id: 'power', mode: 'apply', value: power });
  const handleGetDeviceName = () => onAction({ id: 'device-name', mode: 'read' });
  const handleSetDeviceName = () => onAction({ id: 'device-name', mode: 'apply', value: deviceName });
  const handleGetProfile = () => onAction({ id: 'profile', mode: 'read' });
  const handleSetProfile = () => onAction({ id: 'profile', mode: 'apply', value: profile });
  const handleGetQSession = () => onAction({ id: 'q-session', mode: 'read' });
  const handleSetQSession = () => onAction({ id: 'q-session', mode: 'apply', value: { q: qValue, session } });
  const handleGetQueryParams = () => onAction({ id: 'query-params', mode: 'read' });
  const handleSetQueryParams = () => onAction({ id: 'query-params', mode: 'apply', value: { interval: queryInterval, dwell, append } });
  const handleGetTagFocus = () => onAction({ id: 'tag-focus', mode: 'read' });
  const handleSetTagFocus = () => onAction({ id: 'tag-focus', mode: 'apply', value: tagFocus });
  const handleGetRegion = () => onAction({ id: 'region-band', mode: 'read', ...(extended ? {extended} : {}) });
  const adjustPower = (delta: number) => setPower((current) => clampNumber(current + delta, 0, maximumPower));
  const customStepKHz = customSpace * 125;
  const customEndKHz = customStartKHz + Math.max(0, customCount - 1) * customStepKHz;
  const customRegionError = useMemo(() => {
    if (customStartKHz < REGION_MIN_KHZ || customStartKHz > REGION_MAX_KHZ) {
      return `Start must be ${REGION_MIN_KHZ}..${REGION_MAX_KHZ} kHz`;
    }
    if (customCount < 1 || customCount > 61) {
      return 'Channel count must be 1..61';
    }
    if (customSpace < 1 || customSpace > 255) {
      return 'Space must be 1..255';
    }
    if (customEndKHz > REGION_MAX_KHZ) {
      return `End frequency ${customEndKHz} kHz exceeds ${REGION_MAX_KHZ} kHz`;
    }
    if (safeCustom && !vnGrid(customStartKHz, customCount, customSpace)) {
      return 'Choose a VN channel from 918750 to 922250 kHz in 500 kHz steps. Use spacing 4 for multiple channels.';
    }
    return '';
  }, [customCount, customEndKHz, customSpace, customStartKHz, safeCustom]);
  const deviceNameValidation = useMemo(() => validateBleDeviceName(deviceName), [deviceName]);
  const handleRegionChange = (value: RegionBandSelection) => {
    setRegionSelection(value);
    setRange(false);
    setFirst('0');
    setLast(String(value === 'Custom' ? 0 : lastChannel(value, type113)));
    if (value === 'Custom') {
      setCustomStartKHz(normalizeRegionNumber(settings.regionBand?.startKHz, grid.startKHz));
      setCustomCount(normalizeRegionNumber(settings.regionBand?.count, grid.count));
      setCustomSpace(normalizeRegionNumber(settings.regionBand?.space125KHz, grid.space125KHz));
    }
  };
  const handleSetRegion = () => {
    if (regionSelection === 'Custom' && customRegionError) return;
    return onAction({ id: 'region-band', mode: 'apply', value: { selection: regionSelection, startKHz: customStartKHz, count: customCount, space125KHz: customSpace, save: saveRegion, ...(extended ? {extended} : {}), ...(extended && range && isBand(regionSelection) ? {range:[Number(first),Number(last)] as [number,number]} : {}) } });
  };
  const tagFocusIndicatorStyle: React.CSSProperties = {
    width: 'calc((100% - 0.5rem) / 2)',
    transform: tagFocus ? 'translateX(100%)' : 'translateX(0)',
  };

  return (
    <div className="page-content">
      <PageHeader title="Device settings" className="lg:sr-only" />
      <fieldset disabled={!isConnected || isBusy} aria-label="Device configuration" className="grid min-w-0 grid-cols-1 gap-5 xl:grid-cols-2">
        <SettingsCard actionId="power" activeActionKey={activeActionKey} title="RF power" subtitle={a01 ? "US · 24 dBm maximum" : undefined}>
          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              aria-label="Decrease RF power" onClick={() => adjustPower(-1)}
              className="h-11 w-11 rounded-md border border-[#2563eb]/22 bg-white/54 text-xl font-semibold text-slate-700 shadow-sm transition-colors hover:bg-white/82 sm:h-10 sm:w-10"
            >
              -
            </button>
            <div className="min-w-[104px] rounded-lg border border-[#2563eb]/18 bg-white/48 px-3 py-2 text-center">
              <div className="font-mono text-3xl font-bold text-slate-800">{power}</div>
              <div className="text-sm font-medium text-[#64748b]">dBm</div>
            </div>
            <button
              type="button"
              disabled={power >= maximumPower} aria-label="Increase RF power" onClick={() => adjustPower(1)}
              className="h-11 w-11 rounded-md border border-[#2563eb]/22 bg-white/54 text-xl font-semibold text-slate-700 shadow-sm transition-colors hover:bg-white/82 sm:h-10 sm:w-10"
            >
              +
            </button>
          </div>
          <ActionRow {...actionRowProps} id="power" setDisabled={power>maximumPower} onGet={handleGetPower} onSet={handleSetPower} />
        </SettingsCard>

        <SettingsCard
          actionId="device-name"
          activeActionKey={activeActionKey}
          title="Bluetooth Device Name"
          className=""
        >
          <div>
            <FieldLabel>Name</FieldLabel>
            <input
              type="text"
              id="setting-name" value={deviceName}
              onChange={(event) => setDeviceName(event.target.value)}
              aria-invalid={!deviceNameValidation.valid}
              autoComplete="off"
              spellCheck={false}
              className={`${FIELD_CLASS} font-mono ${!deviceNameValidation.valid ? 'border-[#FF3B30]/60' : ''}`}
            />
            <div className="mt-1.5 flex flex-wrap items-start justify-between gap-x-3 gap-y-1 text-xs font-semibold">
              <span className={deviceNameValidation.valid ? 'text-[#527176]' : 'text-[#C32118]'}>
                {deviceNameValidation.error ?? 'Applied after disconnect and the next advertising cycle'}
              </span>
              <span className={`shrink-0 font-mono ${deviceNameValidation.byteLength > BLE_DEVICE_NAME_MAX_BYTES ? 'text-[#C32118]' : 'text-[#527176]'}`}>
                {deviceNameValidation.byteLength}/{BLE_DEVICE_NAME_MAX_BYTES} UTF-8 bytes
              </span>
            </div>
          </div>
          <ActionRow {...actionRowProps}
            id="device-name"
            onGet={handleGetDeviceName}
            onSet={handleSetDeviceName}
            setDisabled={!deviceNameValidation.valid}
          />
        </SettingsCard>

        <SettingsCard
          actionId="profile"
          activeActionKey={activeActionKey}
          title="RF Link Profile"
          subtitle={profileKnown ? undefined : a01 ? 'Check the 16-bit profile in the FCC console' : 'Select a documented profile before applying.'}
          className=""
        >
          <ProfileSelect value={profile} onChange={setProfile} fcc={a01} />
          <ActionRow {...actionRowProps} id="profile" setDisabled={!profileKnown} onGet={handleGetProfile} onSet={handleSetProfile} />
        </SettingsCard>

        <SettingsCard
          actionId="q-session"
          activeActionKey={activeActionKey}
          title="EPC Gen2"
          className=""
        >
          <div className="grid grid-cols-2 gap-2">
            <div>
              <FieldLabel>Q</FieldLabel>
              <SelectField
                id="q"
                value={qValue}
                options={Q_SELECT_OPTIONS}
                onChange={setQValue}
              />
            </div>
            <div>
              <FieldLabel>Session</FieldLabel>
              <SelectField
                id="session"
                value={session}
                options={extended ? SESSION_SELECT_OPTIONS : SESSION_SELECT_OPTIONS.slice(0,4)}
                onChange={setSession}
              />
            </div>
          </div>
          <ActionRow {...actionRowProps} id="q-session" onGet={handleGetQSession} onSet={handleSetQSession} />
        </SettingsCard>

        <SettingsCard actionId="tag-focus" activeActionKey={activeActionKey} title="Tag Focus" subtitle="Singulation assist">
          <div className="soft-surface relative grid grid-cols-2 rounded-md border border-[#2563eb]/24 p-1">
            <span
              aria-hidden="true"
              className="absolute bottom-1 left-1 top-1 rounded bg-[#eff6ff]/95  ring-1 ring-[#2563eb]/45 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
              style={tagFocusIndicatorStyle}
            />
            {[
              { label: 'OFF', value: false },
              { label: 'ON', value: true },
            ].map((item) => (
              <button
                key={item.label}
                type="button"
                aria-pressed={tagFocus === item.value} onClick={() => setTagFocus(item.value)}
                className={`relative z-10 h-10 rounded text-xs font-bold transition-colors sm:h-9 ${
                  tagFocus === item.value ? 'text-slate-800' : 'text-[#64748b] hover:text-slate-700'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
          <ActionRow {...actionRowProps} id="tag-focus" onGet={handleGetTagFocus} onSet={handleSetTagFocus} />
        </SettingsCard>

        <SettingsCard
          actionId="region-band"
          activeActionKey={activeActionKey}
          title="RFID Region Band"
          className="xl:col-span-2"
        >
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_104px]">
            <div>
              <FieldLabel>Region</FieldLabel>
              {a01 ? <input readOnly aria-label="US band" className={FIELD_CLASS} value="US · Full hopping band" /> :
                <RegionSelectField extended={extended} value={regionSelection} onChange={handleRegionChange} />}
            </div>
            <div className="flex items-end">
              <label className="soft-surface flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-md border border-[#2563eb]/20 bg-white/58 px-2 text-xs font-bold text-[#52666B] sm:h-9">
                <input
                  type="checkbox"
                  disabled={a01}
                  checked={saveRegion}
                  onChange={(event) => setSaveRegion(event.target.checked)}
                  className="h-4 w-4 accent-[#2563eb]"
                />
                Save
              </label>
            </div>
          </div>

          {extended && regionSelection !== 'Custom' && <div className="mt-4 space-y-3 text-sm">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={range} onChange={e => {
                setRange(e.target.checked);
                if (e.target.checked) { setFirst('0'); setLast(String(lastIndex)); }
              }} /> Choose channels · band {bands[regionSelection][0]} · 0–{lastIndex}
            </label>
            {range && <div className="grid grid-cols-2 gap-3">
              <label>First channel<input className={FIELD_CLASS} type="number" min={0} max={lastIndex} value={first} onChange={e => setFirst(e.target.value)} /></label>
              <label>Last channel<input className={FIELD_CLASS} type="number" min={0} max={lastIndex} value={last} onChange={e => setLast(e.target.value)} /></label>
            </div>}
            {invalidRange && <p role="alert" className="text-red-700">Choose an ordered range within 0–{lastIndex}.</p>}
            {!invalidRange && regionSelection === 'VN' && <p className="text-slate-600">
              {918.75 + (range ? Number(first) : 0)*0.5}–{918.75 + (range ? Number(last) : 7)*0.5} MHz · 500 kHz spacing</p>}
            <p className="text-xs text-slate-600">Use channels permitted at your site. Leave Save off for a temporary change. Older apps may not display a subset or an extended preset.</p>
          </div>}
          {regionSelection === 'Custom' && safeCustom && <p className="mt-3 text-xs text-slate-600">This reader uses exact native VN channels for Custom. Other grids are blocked.</p>}
          {!a01 && regionSelection === 'Custom' && (
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_90px_minmax(0,1fr)]">
              <div>
                <FieldLabel>Start Freq, kHz</FieldLabel>
                <input
                  type="number"
                  min={REGION_MIN_KHZ}
                  max={REGION_MAX_KHZ}
                  id="setting-start-freq-khz" value={customStartKHz}
                  onChange={(event) => setCustomStartKHz(normalizeRegionNumber(event.target.value, 0))}
                  className={`${FIELD_CLASS} text-right font-mono ${customRegionError && (customStartKHz < REGION_MIN_KHZ || customStartKHz > REGION_MAX_KHZ) ? 'border-[#FF3B30]/60' : ''}`}
                />
              </div>
              <div>
                <FieldLabel>Count</FieldLabel>
                <input
                  type="number"
                  min={1}
                  max={61}
                  id="setting-count" value={customCount}
                  onChange={(event) => setCustomCount(normalizeRegionNumber(event.target.value, 1))}
                  className={`${FIELD_CLASS} text-right font-mono ${customRegionError && (customCount < 1 || customCount > 61) ? 'border-[#FF3B30]/60' : ''}`}
                />
              </div>
              <div>
                <FieldLabel>Space</FieldLabel>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={255}
                    id="setting-space" value={customSpace}
                    onChange={(event) => setCustomSpace(normalizeRegionNumber(event.target.value, 1))}
                    className={`${FIELD_CLASS} text-right font-mono ${customRegionError && (customSpace < 1 || customSpace > 255) ? 'border-[#FF3B30]/60' : ''}`}
                  />
                  <span className="shrink-0 text-xs font-bold text-[#64748b]">x125 kHz</span>
                </div>
              </div>
              <p className={`font-mono text-xs font-bold sm:col-span-3 ${customRegionError ? 'text-[#C32118]' : 'text-slate-800'}`}>
                {customRegionError || `End ${customEndKHz} kHz (${formatFrequencyMHz(customEndKHz)}), step ${customStepKHz} kHz`}
              </p>
            </div>
          )}

          <ActionRow {...actionRowProps}
            id="region-band"
            onGet={handleGetRegion}
            onSet={handleSetRegion}
            setDisabled={a01 || invalidRange || (regionSelection === 'Custom' && Boolean(customRegionError))}
          />
        </SettingsCard>

        <SettingsCard
          actionId="query-params"
          activeActionKey={activeActionKey}
          title="Query Parameter"
          subtitle="Inventory timing"
          className="xl:col-span-2"
        >
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div>
              <FieldLabel>Interval</FieldLabel>
              <SelectField
                id="interval"
                value={queryInterval}
                options={extended ? INTERVAL_SELECT_OPTIONS : INTERVAL_SELECT_OPTIONS.slice(0,7)}
                onChange={setQueryInterval}
              />
            </div>
            <div>
              <FieldLabel>Dwell</FieldLabel>
              <SelectField
                id="dwell"
                value={clampNumber(dwell, 2, 255)}
                options={extended ? DWELL_SELECT_OPTIONS : DWELL_SELECT_OPTIONS.slice(2)}
                onChange={setDwell}
              />
            </div>
            <div>
              <FieldLabel>Append</FieldLabel>
              <SelectField
                id="append"
                value={append}
                options={extended ? APPEND_SELECT_OPTIONS : APPEND_SELECT_OPTIONS.slice(0,5)}
                onChange={setAppend}
              />
            </div>
          </div>
          <ActionRow {...actionRowProps} id="query-params" onGet={handleGetQueryParams} onSet={handleSetQueryParams} />
        </SettingsCard>

        {extended ? <section className="rf-card xl:col-span-2">
          <h2>Combined RF parameters</h2>
          <p className="mb-3 mt-1 text-sm text-slate-600">Read the current values before applying changes.</p>
          <div className="rf-fields">
            <div className="combined-profile"><label htmlFor="combined-profile">Link profile</label>
              <ProfileSelect combined value={profile} onChange={setProfile} />
            </div>
            <label>Q<input type="number" min={0} max={15} value={Number.isFinite(qValue)?qValue:''} onChange={e=>setQValue(e.target.valueAsNumber)}/></label>
            <label>Session<select value={session} onChange={e=>setSession(Number(e.target.value))}>
              {SESSION_SELECT_OPTIONS.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
            <label>Target<select value={target} onChange={e=>setTarget(Number(e.target.value))}><option value={0}>A</option><option value={1}>B</option></select></label>
          </div>
          <ActionRow {...actionRowProps} id="baseband" onGet={()=>onAction({id:'baseband',mode:'read'})}
            setDisabled={!profileKnown || !Number.isInteger(qValue) || qValue<0 || qValue>15 || !SESSION_OPTIONS.includes(session)}
            onSet={()=>onAction({id:'baseband', mode:'apply', value:{profile,q:qValue,session,target}})}/>
          <p className="mt-4 text-sm text-slate-600">This firmware saves individual settings. Save the selected TagFocus value to keep it across restarts.</p>
          <Button className="mt-3" disabled={!isConnected || isBusy || Boolean(activity)} variant="outline" onClick={()=>onAction({id:'saved-focus',mode:'apply',value:tagFocus})}>Save TagFocus {tagFocus?'on':'off'}</Button>
        </section> : <section className="soft-glass rounded-lg p-3 xl:col-span-2">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-700">Save Configuration</h3>
              <p className="mt-0.5 text-xs font-normal text-[#64748b]">Requires configuration-save support in the installed firmware</p>
            </div>
            <Button onClick={() => { if (!activity) setConfirmSave(true); }} disabled={!isConnected} aria-disabled={Boolean(activity)} title={!isConnected ? 'Connect the NHR-10 before saving configuration' : undefined} variant="primary" size="md" className="h-10 w-full font-bold tracking-wide md:h-9 md:w-auto md:min-w-[220px]">
              Save configuration
            </Button>
          </div>
          {confirmSave && (
            <div role="alertdialog" aria-labelledby="confirm-save-title" className="mt-3 flex flex-col gap-3 rounded-lg border border-[#FF9500]/35 bg-[#FFF7E8] p-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-2.5">
                <AlertTriangle size={18} className="mt-0.5 shrink-0 text-[#C56A00]" />
                <div>
                  <h4 id="confirm-save-title" className="text-xs font-bold text-[#7A3F00]">Persist current configuration?</h4>
                  <p className="mt-0.5 text-xs font-medium leading-4 text-[#8A5A24]">This overwrites the configuration stored in device flash.</p>
                </div>
              </div>
              <div className="flex gap-2 sm:shrink-0">
                <Button variant="outline" size="sm" onClick={() => setConfirmSave(false)} className="h-9 flex-1 sm:min-w-[90px]">Cancel</Button>
                <Button variant="danger" size="sm" onClick={() => { if (!activity) void onAction({ id: 'config', mode: 'save' }); setConfirmSave(false); }} className="h-9 flex-1 sm:min-w-[130px]">Confirm save</Button>
              </div>
            </div>
          )}
        </section>}
      </fieldset>
    </div>
  );
});
