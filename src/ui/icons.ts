import { createElement, Send } from 'lucide';

export const icon = (_name: 'Send'): SVGElement =>
  createElement(Send, { width: 20, height: 20, 'stroke-width': 1.5, 'aria-hidden': 'true' }) as SVGElement;
