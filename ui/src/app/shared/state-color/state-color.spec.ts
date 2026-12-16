import tokens from '../../../styles/theme-tokens.json';
import { STATE_COLORS, STATE_SLOTS, stateVar } from './state-color';

type TokenMap = Record<string, string>;
const light = tokens.light as TokenMap;
const dark = tokens.dark as TokenMap;

describe('state colours', () => {
  it('lists 24 colours', () => {
    expect(STATE_COLORS.length).toBe(24);
  });

  it('has every colour × slot in theme-tokens.json, in light and dark, with a non-empty value', () => {
    for (const color of STATE_COLORS) {
      for (const slot of STATE_SLOTS) {
        const name = `--state-${color}-${slot}`;
        expect(light[name], `light ${name}`).toBeTruthy();
        expect(dark[name], `dark ${name}`).toBeTruthy();
      }
    }
  });

  it('defines the same 182 tokens in both modes', () => {
    expect(Object.keys(light).length).toBe(182);
    expect(Object.keys(dark).sort()).toEqual(Object.keys(light).sort());
  });

  it('builds CSS variable references', () => {
    expect(stateVar('dark-green', 'badge-bg')).toBe('var(--state-dark-green-badge-bg)');
  });
});
