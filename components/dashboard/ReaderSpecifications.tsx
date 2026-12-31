import { profileDetails } from '../../utils/rfProfiles';
import React from 'react';
import type { Settings } from '../../types';

interface Props {
  settings: Settings;
  openSettings?: () => void;
  locked: boolean;
}

export function ReaderSpecifications({ settings: s, openSettings, locked }: Props) {
  const synced = (key: keyof NonNullable<Settings['syncRevision']>) =>
    !s.syncRevision || s.syncRevision[key] > 0;
  const band = synced('regionBand') ? s.regionBand : undefined;
  const lp = synced('linkProfile') ? s.linkProfile : undefined;
  const profile = lp == null ? '' : ['Profile ' + lp, profileDetails(lp)].filter(Boolean).join(' · ');
  const range = band?.min != null && band.max != null ? band.min+'–'+band.max : undefined;
  const fields = [
    band && (range ? band.val + ' (' + range + ')' : band.val),
    synced('power') && s.power + ' dBm',
    profile,
    synced('qSession') && 'Q' + s.qValue,
    synced('qSession') && (s.session === 255 ? 'Auto session' : 'S' + s.session),
    synced('tagFocus') && (s.tagFocus ? 'TagFocus on' : 'TagFocus off'),
  ].filter(Boolean);

  return <p className="text-sm text-slate-600">
    {fields.length > 0 && <strong className="mr-2 font-semibold text-slate-800">Current</strong>}{fields.join(' · ')}
    {openSettings && <button type="button" className="text-action" disabled={locked}
      onClick={openSettings}>Device settings</button>}
  </p>;
}
