import { describe, it, expect } from 'vitest';
import { deadlinesFor, electionPhase, emptySettings, parseSettings, validateSettings } from '../src/change-settings.ts';

const settings = () => parseSettings({ semester: '11520', phases: {
  p1: { deadline: ' 115/12/31 前 ', start: '2027-01-04T09:00', end: '2027-01-06T12:00' }, add: { deadline: '116/3/1 前', start: '2027-02-22T09:00', end: '2027-03-01T12:00' },
} });

describe('課程異動申請單的設定', () => {
  it('缺檔或格式不對等於沒有設定', () => {
    for (const bad of [null, {}, [], 'x', { phases: 3 }, { phases: { p1: null } }]) expect(parseSettings(bad)).toEqual(emptySettings());
  });
  it('只顯示有填的期限；學期不同時不顯示', () => {
    expect(deadlinesFor(settings(), '11520')).toEqual([['第1次選課', '115/12/31 前'], ['加退選', '116/3/1 前']]);
    expect(deadlinesFor(settings(), '11610')).toEqual([]);
  });
  it.each([['2027-01-04T08:59', ''], ['2027-01-04T09:00', '第1次選課'], ['2027-01-06T12:00', '第1次選課'], ['2027-01-06T12:01', ''], ['2027-02-25T10:00', '']])('%s 是「%s」期間（加退選不算）', (now, phase) => {
    expect(electionPhase(settings(), '11520', now)).toBe(phase);
    expect(electionPhase(settings(), '11610', now)).toBe('');
  });
  it('選課起訖要成對，結束晚於開始', () => {
    const s = settings();
    expect(validateSettings(s)).toEqual([]);
    s.phases.p1.end = '2027-01-04T09:00'; s.phases.p2.start = '2027-01-11T09:00';
    expect(validateSettings(s)).toHaveLength(2);
  });
});
