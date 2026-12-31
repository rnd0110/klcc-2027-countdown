import { createElement, Smile } from 'lucide';
import { h } from './dom';
import { icon } from './icons';
import { S } from '../content/strings';

type PickerTab = 'emoji' | 'kaomoji' | 'gif';

const EMOJIS = [
  '🎆', '🎇', '✨', '🎉', '🎊', '🥂', '🍾', '🔥',
  '💥', '🍇', '🌃', '🏙️', '🎶', '💃', '🕺', '🫶',
  '🥳', '🤩', '💰', '🧧', '🐉', '🌟', '⚡', '👑',
  '🚀', '🎯', '🍀', '💎', '🎸', '🎤', '❤️‍🔥', '🙌',
];

const KAOMOJI = [
  '(ﾉ◕ヮ◕)ﾉ*:･ﾟ✧', 'ヾ(≧▽≦*)o', '✧*｡٩(ˊᗜˋ*)و✧*｡', '☆*:.｡.o(≧▽≦)o.｡.:*☆',
  '٩(｡•́‿•̀｡)۶', '(*≧ω≦)', '(つ✧ω✧)つ', '╰(*°▽°*)╯',
  '(ノ^o^)ノ', '♪┏(・o･)┛♪', '(╯°□°）╯︵ ┻━┻', '(ง •̀_•́)ง',
  '(*•̀ᴗ•́*)و ̑̑', '(✿◠‿◠)', '(人*´∀｀)｡*ﾟ+', '(≧∇≦)ﾉ',
  'ヽ(✿ﾟ▽ﾟ)ノ', '(✧ω✧)', '＼(≧▽≦)／', 'o(*^▽^*)┛',
];

const CURATED_GIFS: { label: string; url: string }[] = [
  { label: '煙花', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f386/512.gif' },
  { label: '仙女棒', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f387/512.gif' },
  { label: '拉炮', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f389/512.gif' },
  { label: '派對', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f973/512.gif' },
  { label: '炸裂', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f525/512.gif' },
  { label: '閃耀', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/2728/512.gif' },
  { label: '乾杯', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f942/512.gif' },
  { label: '葡萄', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f347/512.gif' },
  { label: '衝呀', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f680/512.gif' },
  { label: '暴富', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f4b0/512.gif' },
];

function isValidHttpsUrl(raw: string): boolean {
  try {
    return new URL(raw).protocol === 'https:';
  } catch {
    return false;
  }
}

/** The one control left on screen, with a sleek obsidian-glass Emoji / Kaomoji / GIF picker. */
export class DanmakuBar {
  readonly el: HTMLFormElement;
  private input = h('input', {
    type: 'text',
    maxlength: 120,
    placeholder: S.danmakuPlaceholder,
    'aria-label': S.danmaku,
    autocomplete: 'off',
    enterkeyhint: 'send',
  });
  private pickerBtn: HTMLButtonElement;
  private popover: HTMLDivElement;
  private bodyEl = h('div', { class: 'dm-picker-body' });
  private tabButtons: Record<PickerTab, HTMLButtonElement>;
  private open = false;
  private activeTab: PickerTab = 'emoji';
  private sendFn: (text: string) => void;

  constructor(send: (text: string) => void) {
    this.sendFn = send;

    const smileIcon = createElement(Smile, { width: 19, height: 19, 'stroke-width': 1.6, 'aria-hidden': 'true' }) as SVGElement;
    this.pickerBtn = h('button', {
      type: 'button',
      class: 'dm-picker-btn',
      'aria-label': '表情與 GIF',
      'aria-expanded': 'false',
      title: 'Emoji / 顏文字 / GIF',
      onclick: (e: MouseEvent) => {
        e.stopPropagation();
        this.toggle();
      },
    }, smileIcon);

    this.tabButtons = {
      emoji: this.makeTab('emoji', 'Emoji'),
      kaomoji: this.makeTab('kaomoji', '顏文字'),
      gif: this.makeTab('gif', 'GIF'),
    };

    const tabs = h('div', { class: 'dm-picker-tabs', role: 'tablist' },
      this.tabButtons.emoji,
      this.tabButtons.kaomoji,
      this.tabButtons.gif,
    );

    this.popover = h('div', { class: 'dm-picker', role: 'dialog', 'aria-label': '表情與 GIF 選擇器', hidden: true },
      tabs,
      this.bodyEl,
    );

    this.el = h('form', {
      class: 'dm-bar',
      onsubmit: (e: Event) => {
        e.preventDefault();
        const text = this.input.value.trim();
        if (text) this.sendFn(text);
        this.input.value = '';
        this.close();
      },
      onkeydown: (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          if (this.open) {
            e.preventDefault();
            this.close();
          } else {
            this.input.blur();
          }
        }
      },
    },
    this.popover,
    this.input,
    this.pickerBtn,
    h('button', { type: 'submit', 'aria-label': S.send }, icon('Send')));

    this.renderTab('emoji');

    document.addEventListener('pointerdown', (e) => {
      if (!this.open) return;
      if (!this.el.contains(e.target as Node)) this.close();
    });

    // Close picker automatically when final10 or dm-hold hides the bar.
    const observer = new MutationObserver(() => {
      if (this.open && (document.body.dataset.phase === 'final10' || document.body.classList.contains('dm-hold'))) {
        this.close();
      }
    });
    observer.observe(document.body, { attributes: true, attributeFilter: ['data-phase', 'class'] });
  }

  private makeTab(tab: PickerTab, label: string): HTMLButtonElement {
    return h('button', {
      type: 'button',
      class: 'dm-picker-tab',
      role: 'tab',
      'aria-selected': 'false',
      onclick: () => this.renderTab(tab),
    }, label);
  }

  private toggle(): void {
    if (this.open) this.close();
    else {
      this.open = true;
      this.popover.hidden = false;
      this.pickerBtn.classList.add('is-active');
      this.pickerBtn.setAttribute('aria-expanded', 'true');
    }
  }

  close(): void {
    if (!this.open) return;
    this.open = false;
    this.popover.hidden = true;
    this.pickerBtn.classList.remove('is-active');
    this.pickerBtn.setAttribute('aria-expanded', 'false');
  }

  private insertText(snippet: string): void {
    const el = this.input;
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    const next = el.value.slice(0, start) + snippet + el.value.slice(end);
    el.value = next.slice(0, el.maxLength > 0 ? el.maxLength : 120);
    const caret = Math.min(start + snippet.length, el.value.length);
    el.focus();
    el.setSelectionRange(caret, caret);
  }

  private sendGif(url: string): void {
    const caption = this.input.value.trim();
    const payload = caption ? `gif:${url} ${caption}` : `gif:${url}`;
    this.sendFn(payload);
    this.input.value = '';
    this.close();
  }

  private renderTab(tab: PickerTab): void {
    this.activeTab = tab;
    (Object.keys(this.tabButtons) as PickerTab[]).forEach((key) => {
      const btn = this.tabButtons[key];
      const active = key === this.activeTab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    if (tab === 'emoji') {
      const grid = h('div', { class: 'dm-emoji-grid' },
        ...EMOJIS.map((emoji) => h('button', {
          type: 'button',
          class: 'dm-emoji-item',
          title: emoji,
          onclick: () => this.insertText(emoji),
        }, emoji)),
      );
      this.bodyEl.replaceChildren(grid);
      return;
    }

    if (tab === 'kaomoji') {
      const grid = h('div', { class: 'dm-kaomoji-grid' },
        ...KAOMOJI.map((k) => h('button', {
          type: 'button',
          class: 'dm-kaomoji-item',
          title: k,
          onclick: () => this.insertText(k),
        }, k)),
      );
      this.bodyEl.replaceChildren(grid);
      return;
    }

    const grid = h('div', { class: 'dm-gif-grid' },
      ...CURATED_GIFS.map((g) => h('button', {
        type: 'button',
        class: 'dm-gif-item',
        title: g.label,
        onclick: () => this.sendGif(g.url),
      },
      h('img', { src: g.url, alt: g.label, loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' }),
      h('span', {}, g.label))),
    );

    const urlInput = h('input', {
      type: 'url',
      class: 'dm-gif-url',
      placeholder: '貼上 https:// .gif / .webp 網址…',
      'aria-label': '自訂 GIF 網址',
      autocomplete: 'off',
      onkeydown: (e: KeyboardEvent) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          submitCustom();
        }
      },
    });

    const submitCustom = (): void => {
      const url = urlInput.value.trim();
      if (!isValidHttpsUrl(url)) {
        urlInput.classList.add('is-invalid');
        urlInput.focus();
        return;
      }
      urlInput.classList.remove('is-invalid');
      this.sendGif(url);
      urlInput.value = '';
    };

    const customRow = h('div', { class: 'dm-gif-custom' },
      urlInput,
      h('button', {
        type: 'button',
        class: 'dm-gif-send',
        onclick: submitCustom,
      }, S.send),
    );

    this.bodyEl.replaceChildren(grid, customRow);
  }
}
