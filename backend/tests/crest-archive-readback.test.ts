import { describe, expect, it } from 'vitest';
import { archiveSplit } from '../src/modules/manager-mode/auction-snapshot.repository.js';
import { archiveRemainingUnits, archiveSpentUnits } from '../src/domain/purse.js';

describe('archive read-back keeps crest spend (no runtime snapshot)', () => {
  it('splits crest units out of room_members.spent_units and preserves the carried purse', () => {
    const team = { startingBudgetUnits: 200, spentUnits: 10, crestSpentLakhs: 120 };
    const stored = archiveSpentUnits(team); // 10 player + ceil(120/50)=3
    const split = archiveSplit({ id: 't1', spent_units: stored }, [
      { winning_team_id: 't1', final_price_units: 6 }, { winning_team_id: 't1', final_price_units: 4 }, { winning_team_id: 't2', final_price_units: 9 },
    ]);
    expect(split.spentUnits).toBe(10);
    expect(split.crestSpentLakhs).toBe(150);
    const rebuilt = { startingBudgetUnits: 200, ...split };
    expect(archiveRemainingUnits(rebuilt, 10)).toBe(archiveRemainingUnits(team, 10));
  });
  it('omits crest fields for rooms without a crest', () => {
    expect(archiveSplit({ id: 't1', spent_units: 5 }, [{ winning_team_id: 't1', final_price_units: 5 }])).toEqual({ spentUnits: 5 });
  });
});
