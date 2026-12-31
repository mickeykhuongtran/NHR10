import { describe, expect, it } from 'vitest';
import { parseBatterySnapshot } from '../utils/battery';

const snapshot = {
  cmd: 'GB', voltage: 8869, state: 'NORMAL', load: 'idle',
  battery_mv: 7920, level: 72, full: false, src: 'bq', valid: true,
  chg: 'fast CC', fault: 0,
};

describe('firmware battery presentation', () => {
  it('uses the device estimate instead of treating elevated charging FETOUT as 100%', () => {
    expect(parseBatterySnapshot(snapshot, 123)).toMatchObject({
      visualPercent: 72, voltageMv: 8869, batteryVoltageMv: 7920,
      source: 'bq', gaugeSource: 'firmware', valid: true, full: false,
      stale: false, receivedAtMs: 123,
    });
  });

  it('preserves certified full and the actual battery voltage without clamping it to 8400 mV', () => {
    expect(parseBatterySnapshot({ ...snapshot, level: 100, full: true, battery_mv: 8397, chg: 'terminated' }))
      .toMatchObject({ visualPercent: 100, full: true, batteryVoltageMv: 8397, stale: false });
  });

  it('accepts an unplugged FETOUT estimate from the firmware', () => {
    expect(parseBatterySnapshot({ ...snapshot, voltage: 7550, battery_mv: 7650, level: 55, src: 'fetout' }))
      .toMatchObject({ visualPercent: 55, source: 'fetout', batteryVoltageMv: 7650 });
  });

  it.each([73, -1])('keeps invalid/held level %s unavailable instead of recomputing fresh 100%', level => {
    const result = parseBatterySnapshot({ ...snapshot, level, valid: false, battery_mv: 0, src: 'unknown' });
    expect(result).toMatchObject({ stale: true, valid: false, full: false, source: 'unknown' });
    expect(result?.batteryVoltageMv).toBeUndefined();
    expect(result?.visualPercent).not.toBe(100);
  });

  it.each([101, -1, 'bad', 1.5])('marks a malformed modern level %s unavailable', level => {
    expect(parseBatterySnapshot({ ...snapshot, level })).toMatchObject({ stale: true, valid: false });
  });

  it('does not accept a string validity flag as fresh telemetry', () => {
    expect(parseBatterySnapshot({ ...snapshot, valid: 'false' })).toMatchObject({ stale: true, valid: false });
  });

  it('retains the voltage estimate for older GB packets', () => {
    expect(parseBatterySnapshot({ cmd: 'GB', voltage: 7700, state: 'NORMAL', chg: 'not charging' }))
      .toMatchObject({ visualPercent: 60, gaugeSource: 'legacy-voltage', stale: false });
  });

  it.each([12, 99, 3.9, 20000])('rejects implausible legacy millivolts %s', voltage => {
    expect(parseBatterySnapshot({ cmd: 'GB', voltage, state: 'NORMAL' })).toBeNull();
  });
});
