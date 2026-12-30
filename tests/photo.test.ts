import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetGeminiForTests } from '../packages/providers/gemini';
import { pictureKind, wordsForPhoto } from '../packages/providers/gemini-photo';

const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64');
const says = (value: unknown, status = 200) =>
  vi.fn(
    async (_url: unknown, _init?: RequestInit) =>
      new Response(
        JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] } }] }),
        { status },
      ),
  );

describe('a photo becomes a search', () => {
  beforeEach(() => {
    resetGeminiForTests();
    vi.stubEnv('GEMINI_API_KEY', 'test-key');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('gives the words and two other guesses, and sends the picture once', async () => {
    const f = says({
      words: ' Hot  Wheels Corvette ',
      others: ['toy car', 'Hot Wheels Corvette', 'die cast car'],
    });
    expect(await wordsForPhoto(jpeg, f)).toEqual({
      words: 'Hot Wheels Corvette',
      others: ['toy car', 'die cast car'],
    });
    expect(f).toHaveBeenCalledTimes(1);
    const sent = JSON.parse(String(f.mock.calls[0][1]?.body));
    expect(sent.contents[0].parts[1].inline_data).toEqual({ mime_type: 'image/jpeg', data: jpeg });
    expect(String(f.mock.calls[0][0])).not.toContain('test-key');
  });
  it('takes no price, link or markup from the picture', async () => {
    expect(
      await wordsForPhoto(
        jpeg,
        says({ words: 'phone ₹1', others: ['https://evil.example', '<b>x</b>'] }),
      ),
    ).toEqual({ words: '', others: [], reason: 'nothing' });
  });
  it('sends nothing that is no picture, and nothing without a key', async () => {
    const f = says({ words: 'x', others: [] });
    expect((await wordsForPhoto(Buffer.from('<svg onload=1>').toString('base64'), f)).reason).toBe(
      'not_a_picture',
    );
    vi.stubEnv('GEMINI_API_KEY', '');
    expect((await wordsForPhoto(jpeg, f)).reason).toBe('unconfigured');
    expect(f).not.toHaveBeenCalled();
  });
  it('says so when the model fails', async () => {
    expect((await wordsForPhoto(jpeg, says({}, 500))).reason).toBe('error');
  });
  it('knows pictures by their first bytes', () => {
    expect(pictureKind(Buffer.from('RIFF1234WEBPVP8 '))).toBe('image/webp');
    expect(pictureKind(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0]))).toBe('image/png');
    expect(pictureKind(Buffer.from('GIF89a'))).toBeNull();
  });
});
