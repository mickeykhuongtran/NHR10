// ZK EX10 SDK V6.8, User Manual v2.25 §8.4.31, p.85, Format 1.
// GLP/SLP and GRP/SRP use 6-bit IDs. Do not truncate 16-bit Format 2 IDs.
// IDs 15 and 53 have the same three published parameters but are distinct.
export const rfProfiles = [
  { id: 1,  blf: 640, encoding: 'Miller 2', tari: 7.5 },
  { id: 3,  blf: 320, encoding: 'Miller 2', tari: 20 },
  { id: 5,  blf: 320, encoding: 'Miller 4', tari: 20 },
  { id: 7,  blf: 250, encoding: 'Miller 4', tari: 20 },
  { id: 11, blf: 640, encoding: 'FM0',      tari: 7.5 },
  { id: 12, blf: 320, encoding: 'Miller 2', tari: 15 },
  { id: 13, blf: 160, encoding: 'Miller 8', tari: 20 },
  { id: 15, blf: 640, encoding: 'Miller 4', tari: 7.5 },
  { id: 50, blf: 640, encoding: 'FM0',      tari: 6.25 },
  { id: 51, blf: 640, encoding: 'Miller 2', tari: 6.25 },
  { id: 52, blf: 426, encoding: 'FM0',      tari: 15 },
  { id: 53, blf: 640, encoding: 'Miller 4', tari: 7.5 },
] as const;

export const presets = [
  { mode: 'quick', label: 'Quick', id: 11, q: 2, session: 0, focus: false, purpose: 'Small groups of tags close to the reader.' },
  { mode: 'standard', label: 'Standard', id: 53, q: 4, session: 1, focus: true, purpose: 'Everyday stock counts and item searches.' },
  { mode: 'deep', label: 'Deep', id: 13, q: 4, session: 1, focus: true, purpose: 'Tags that respond intermittently or are hard to read.' },
] as const;
export type Preset = typeof presets[number]['mode'];
export const profileById = (id: number) => rfProfiles.find(p => p.id === id);
export const profileName = (id: number) => {
  const preset = presets.find(p => p.id === id);
  return preset ? preset.label + ' ' + id : 'Profile ' + id;
};
export const profileDetails = (id: number) => {
  const p = profileById(id);
  return p ? 'BLF ' + p.blf + ' kHz · ' + p.encoding + ' · Tari ' + p.tari + ' µs' : '';
};
