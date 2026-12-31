/** The only pictures the audience may post: anything else would let a stranger put any image on every screen. */
export const CURATED_GIFS: { label: string; url: string }[] = [
  { label: '煙花', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f386/512.gif' },
  { label: '仙女棒', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f31f/512.gif' },
  { label: '拉炮', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f389/512.gif' },
  { label: '派對', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f973/512.gif' },
  { label: '炸裂', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f525/512.gif' },
  { label: '閃耀', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/2728/512.gif' },
  { label: '乾杯', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f942/512.gif' },
  { label: '葡萄', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f347/512.gif' },
  { label: '衝呀', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f680/512.gif' },
  { label: '暴富', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f911/512.gif' },
];

const URLS = new Set(CURATED_GIFS.map((g) => g.url));
export const isBuiltInGif = (url: string): boolean => URLS.has(url);
