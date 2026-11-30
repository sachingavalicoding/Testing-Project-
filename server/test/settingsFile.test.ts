import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.ts';
import { defaultSettings, fromSettingsFile, toSettingsFile } from '../src/settings.ts';

const mine = () => ({ ...defaultSettings(loadConfig()), dailyLossCap: 1234, capitalPerTrade: 0, disabledPatterns: ['squeeze'] });

describe('settings file', () => {
  it('gives back the same settings after export and import', () => {
    const text = JSON.stringify(toSettingsFile(mine()));
    expect(fromSettingsFile(JSON.parse(text))).toEqual(mine());
  });

  it('refuses other files, other versions and bad values', () => {
    for (const bad of [null, 5, {}, { settings: mine() }]) expect(() => fromSettingsFile(bad)).toThrow(/not a Stock IQ settings file/);
    expect(() => fromSettingsFile({ ...toSettingsFile(mine()), version: 2 })).toThrow(/different version/);
    expect(() => fromSettingsFile(toSettingsFile({ ...mine(), dailyLossCap: -1 }))).toThrow(/daily loss cap/);
  });
});
