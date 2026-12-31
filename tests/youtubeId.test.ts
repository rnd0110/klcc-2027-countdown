import { describe, expect, it } from 'vitest';
import { extractYouTubeId } from '../src/features/youtubeId';

const ID = '3o0T4z6oT4Y';

describe('extractYouTubeId', () => {
  it.each([
    ID, `  ${ID}  `,
    `https://www.youtube.com/watch?v=${ID}`, `https://youtube.com/watch?t=3&v=${ID}`,
    `https://m.youtube.com/watch?v=${ID}`, `https://music.youtube.com/watch?v=${ID}&list=x`,
    `https://youtu.be/${ID}?si=abc`, `youtu.be/${ID}`,
    `https://www.youtube.com/embed/${ID}`, `https://www.youtube.com/live/${ID}?feature=share`,
    `https://youtube.com/shorts/${ID}`,
  ])('parses %s', (input) => expect(extractYouTubeId(input)).toBe(ID));

  it.each(['', 'hello', 'https://example.com/watch?v=3o0T4z6oT4Y', 'https://youtube.com/watch?v=short', 'javascript:alert(1)', `https://youtube.com.evil.io/watch?v=${ID}`])(
    'rejects %s', (input) => expect(extractYouTubeId(input)).toBeNull());
});
