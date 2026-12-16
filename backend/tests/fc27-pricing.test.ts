import { describe, expect, it } from 'vitest';
import { fc26BasePriceUnits, fc27BasePriceUnits, roomBasePriceUnits } from '../src/domain/pricing.js';
import { toCr } from '../src/domain/money.js';

const cr = (overall: number) => toCr(fc27BasePriceUnits({ overall }));

describe('FC27 base pricing (OVR only)', () => {
  it('prices 83 and below at 1 Cr', () => {
    expect(cr(1)).toBe(1);
    expect(cr(82)).toBe(1);
    expect(cr(83)).toBe(1);
  });
  it('prices 84 to 88 at 3 Cr', () => {
    expect(cr(84)).toBe(3);
    expect(cr(86)).toBe(3);
    expect(cr(88)).toBe(3);
  });
  it('prices 89 and above at 5 Cr', () => {
    expect(cr(89)).toBe(5);
    expect(cr(91)).toBe(5);
    expect(cr(99)).toBe(5);
  });
  it('uses internal units (2 per Cr)', () => {
    expect(fc27BasePriceUnits({ overall: 83 })).toBe(2);
    expect(fc27BasePriceUnits({ overall: 84 })).toBe(6);
    expect(fc27BasePriceUnits({ overall: 89 })).toBe(10);
  });
  it('ignores any other property such as position or draft pool', () => {
    const extra = { overall: 90, position: 'GK', draftPool: 'UNDERDOG' } as { overall: number };
    expect(fc27BasePriceUnits(extra)).toBe(10);
    expect(roomBasePriceUnits('FC27', { overall: 90, draftPool: 'UNDERDOG' })).toBe(10);
  });
  it('dispatches FC26 rooms to the unchanged FC26 pricing', () => {
    expect(roomBasePriceUnits('FC26', { overall: 89 })).toBe(fc26BasePriceUnits({ overall: 89, draftPool: 'REGULAR' }));
    expect(roomBasePriceUnits('FC26', { overall: 89 })).toBe(6);
    expect(roomBasePriceUnits('FC26', { overall: 90 })).toBe(10);
    expect(roomBasePriceUnits('FC26', { overall: 99, draftPool: 'UNDERDOG' })).toBe(2);
    expect(roomBasePriceUnits('FC26', { overall: 89 }, 88)).toBe(10);
  });
});
