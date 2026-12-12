// The in-game rules guide must render every section from the rule data without gaps.
import { describe, expect, it } from 'vitest';
import { RULES_SECTIONS, rulesHtml } from '../src/war/ui/rules';
import { AGES, ECONOMY, WAR } from '../src/war/data';

describe('rules guide', () => {
  it('renders every section with no missing values', () => {
    for (const s of RULES_SECTIONS) {
      const html = rulesHtml(s.id);
      expect(html, s.id).not.toMatch(/undefined|NaN|\[object Object\]/);
      expect(html.length, s.id).toBeGreaterThan(300);
    }
  });
  it('quotes the real numbers from the rule data', () => {
    const start = rulesHtml('start');
    expect(start).toContain(`${AGES[1].needs!.population} people and ${AGES[1].needs!.provinces} provinces`);
    expect(rulesHtml('goal')).toContain(`at least ${WAR.victory.throne.gates} of the 10 Crown gates`);
    expect(rulesHtml('land')).toContain(`Cost: ${ECONOMY.claims.baseWood} wood`);
  });
  it('has no em dashes (house style)', () => {
    for (const s of RULES_SECTIONS) expect(rulesHtml(s.id)).not.toContain('—');
  });
});
