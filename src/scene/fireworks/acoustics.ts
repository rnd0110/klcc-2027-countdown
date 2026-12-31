import type { ShellType } from '../../core/types';
import type { PlayOpts } from '../../audio/AudioEngine';

type Style = NonNullable<PlayOpts['style']>;

/** Each shell type's acoustic signature. */
export const SHELL_STYLE: Record<ShellType, Style> = {
  peony: 'crisp', chrysanthemum: 'crisp', saturn: 'crisp',
  kamuro: 'heavy', mega: 'heavy',
  crossette: 'multi', double: 'multi',
  strobe: 'crackle', palm: 'crackle',
  tourbillon: 'whistle',
};
