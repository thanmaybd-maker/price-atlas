import { describe, expect, it, vi } from 'vitest';
import { meantWords } from '../packages/jobs/meant';

const shelf = new Map(
  Object.entries({ wireless: 80, headphones: 90, headphone: 20, samsung: 70, galaxy: 60, gym: 5, lamp: 30, cooking: 9, mother: 5, kettle: 12, foyer: 5, lite: 30, litre: 15 }),
);
const words = async () => shelf;

describe('what a shopper meant', () => {
  it('sends known words out without asking anybody', async () => {
    const ask = vi.fn();
    expect(await meantWords('wireless headphones under two thousand', { words, ask })).toBe(
      'wireless headphones under 2000',
    );
    expect(await meantWords('Samsung Galaxy S25', { words, ask })).toBe('Samsung Galaxy S25');
    expect(ask).not.toHaveBeenCalled();
  });
  it('takes the word of Gemini for a slip and for a whole sentence', async () => {
    const ask = vi.fn(async () => ({ refined: 'wireless headphones' }));
    expect(await meantWords('wireles hedphones', { words, ask })).toBe('wireless headphones');
    await meantWords('i want headphones for my mother please', { words, ask });
    expect(ask).toHaveBeenCalledTimes(2);
  });
  it('leaves a name alone that Gemini knows', async () => {
    expect(await meantWords('lamyy pen', { words, ask: async () => ({}) })).toBe('lamyy pen');
  });
  it('takes the nearest known word when Gemini fails or is slow', async () => {
    const fails = async () => Promise.reject(new Error('down'));
    expect(await meantWords('wireles hedphones', { words, ask: fails })).toBe(
      'wireless headphones',
    );
    vi.useFakeTimers();
    const slow = meantWords('samsng galxy s25', { words, ask: () => new Promise(() => {}) });
    await vi.advanceTimersByTimeAsync(4600);
    expect(await slow).toBe('samsung galaxy s25');
    vi.useRealTimers();
  });
  it('never blocks a search when the catalogue cannot be read', async () => {
    expect(
      await meantWords('wireles hedphones', { words: async () => Promise.reject(new Error('x')) }),
    ).toBe('wireles hedphones');
  });
  it('does not turn a rare word into another thing while Gemini is slow', async () => {
    const busy = async () => ({ reason: 'error' });
    expect(await meantWords('philips fryer', { words, ask: busy })).toBe('philips fryer');
    expect(await meantWords('oil 1 litre', { words, ask: busy })).toBe('oil 1 litre');
    expect(await meantWords('wireles hedphones', { words, ask: busy })).toBe(
      'wireless headphones',
    );
  });
});
