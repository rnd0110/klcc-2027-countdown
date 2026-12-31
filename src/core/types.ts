export type Phase = 'countdown' | 'final10' | 'celebrating';
export type TowerStatus = 'standing' | 'collapsing' | 'collapsed' | 'rebuilding';
export type ShellType = 'peony' | 'chrysanthemum' | 'kamuro' | 'palm' | 'crossette' | 'tourbillon' | 'saturn' | 'strobe' | 'double' | 'mega';
export type PaletteId = 'champagne' | 'platinum' | 'rose' | 'ember' | 'sapphire' | 'crimson' | 'emerald' | 'violet';
export type CameraShot = 'countdown' | 'approach' | 'final10' | 'celebrating' | 'collapse' | 'aftermath' | 'rebuild' | 'stage';
export type QualityTier = 'high' | 'medium' | 'low';
export type YouTubeMode = 'closed' | 'visible' | 'audioOnly';
export type GrapeMode = 'spain' | 'fast';
export type Vec3 = [x: number, y: number, z: number];

export interface PartyConfig { title: string; headline: string; targetTime: number; ytVideoId: string }
