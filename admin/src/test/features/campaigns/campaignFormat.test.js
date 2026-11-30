import { describe, expect, it } from 'vitest';
import { formatMinutes, sendEstimate } from '@/features/campaigns/campaignFormat';

describe('sendEstimate', () => {
  it('divides the audience by the speed, and rounds up', () => {
    expect(sendEstimate({ eligible: 450, ratePerMinute: 100, remainingToday: null, dailyLimit: null })).toEqual({ minutes: 5, days: 1 });
    expect(sendEstimate({ eligible: 1, ratePerMinute: 100, remainingToday: null, dailyLimit: null })).toEqual({ minutes: 1, days: 1 });
  });

  it('adds days when the audience is larger than what is left today and the daily limit', () => {
    expect(sendEstimate({ eligible: 2500, ratePerMinute: 100, remainingToday: 300, dailyLimit: 1000 })).toEqual({ minutes: 25, days: 4 });
    expect(sendEstimate({ eligible: 300, ratePerMinute: 100, remainingToday: 300, dailyLimit: 1000 })).toEqual({ minutes: 3, days: 1 });
    expect(sendEstimate({ eligible: 10_000, ratePerMinute: 100, remainingToday: 1000, dailyLimit: 1000 }).days).toBe(10);
  });

  it('has nothing to estimate for an empty audience or an unknown speed', () => {
    expect(sendEstimate({ eligible: 0, ratePerMinute: 100 })).toEqual({ minutes: 0, days: 1 });
    expect(sendEstimate({ eligible: 50, ratePerMinute: null })).toEqual({ minutes: 0, days: 1 });
  });
});

describe('formatMinutes', () => {
  it('reads naturally', () => {
    expect(formatMinutes(0)).toBe('under a minute');
    expect(formatMinutes(1)).toBe('about 1 minute');
    expect(formatMinutes(45)).toBe('about 45 minutes');
    expect(formatMinutes(60)).toBe('about 1 hour');
    expect(formatMinutes(100)).toBe('about 1.7 hours');
  });
});
