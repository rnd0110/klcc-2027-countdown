import { REHEARSE_LEAD_MS, type LiveCommand, type StageScreensState } from './liveSync';
import type { Phase, TowerStatus } from './types';
import { grapeRunDuration } from '../features/GrapeTimer';

/** How long a finished grape run stays visible on late join before being ignored as stale before midnight. */
export const GRAPE_DONE_HOLD_MS = 60_000;

export type FxAction = 'salvo' | 'landmarks' | 'sparks' | 'bombKlcc' | 'rebuildKlcc';

export interface StageCommandDeps {
  applyScreens(state: StageScreensState): void;
  applyDanmaku(text: string, pinned: boolean): void;
  applyConfig(patch: { title?: string; headline?: string; targetTime?: number }): void;
  rehearse(targetTime: number): void;
  celebrate(at: number): void;
  reset(targetTime: number): void;
  setOverdrive(on: boolean): void;
  triggerFx(action: FxAction): void;
  defaultTarget(): number;
  getState(): { phase: Phase; targetTime: number; towerStatus: TowerStatus };
}

export function createStageCommandHandler(deps: StageCommandDeps) {
  let timelineTs = 0;
  let lastResetTs = 0;
  let overdriveCmd: { on: boolean; ts: number } | null = null;

  return (cmd: LiveCommand, meta: { retained?: boolean } = {}): void => {
    const retained = meta.retained === true;
    if (cmd.type === 'screens') {
      deps.applyScreens(cmd.state);
      return;
    }
    if (cmd.type === 'danmaku') {
      deps.applyDanmaku(cmd.text, cmd.pinned === true);
      return;
    }
    if (cmd.type === 'config') {
      const patch: { title?: string; headline?: string; targetTime?: number } = {};
      if (cmd.title !== undefined) patch.title = cmd.title;
      if (cmd.headline !== undefined) patch.headline = cmd.headline;
      if (cmd.targetTime !== undefined && cmd.ts >= timelineTs) {
        timelineTs = cmd.ts;
        patch.targetTime = cmd.targetTime;
      }
      if (Object.keys(patch).length > 0) deps.applyConfig(patch);
      return;
    }

    switch (cmd.action) {
      case 'rehearse10': {
        if (cmd.ts < timelineTs) return;
        timelineTs = cmd.ts;
        lastResetTs = Math.max(lastResetTs, cmd.ts);
        const targetTime = cmd.ts + REHEARSE_LEAD_MS;
        deps.rehearse(targetTime);
        if (overdriveCmd && overdriveCmd.ts > (deps.getState().phase === 'celebrating' ? targetTime : cmd.ts)) {
          deps.setOverdrive(overdriveCmd.on);
        } else if (deps.getState().phase !== 'celebrating') {
          deps.setOverdrive(false);
        }
        return;
      }
      case 'celebrate': {
        if (cmd.ts < timelineTs) return;
        timelineTs = cmd.ts;
        deps.celebrate(cmd.ts);
        if (overdriveCmd && overdriveCmd.ts > cmd.ts) deps.setOverdrive(overdriveCmd.on);
        return;
      }
      case 'reset': {
        if (cmd.ts < timelineTs) return;
        timelineTs = cmd.ts;
        lastResetTs = Math.max(lastResetTs, cmd.ts);
        const def = deps.defaultTarget();
        const st = deps.getState();
        if (!(retained && st.targetTime === def && st.towerStatus === 'standing')) {
          deps.reset(def);
        }
        if (overdriveCmd && overdriveCmd.ts > cmd.ts) deps.setOverdrive(overdriveCmd.on);
        else deps.setOverdrive(false);
        return;
      }
      case 'overdriveOn':
      case 'overdriveOff': {
        const on = cmd.action === 'overdriveOn';
        if (overdriveCmd && cmd.ts < overdriveCmd.ts) return;
        overdriveCmd = { on, ts: cmd.ts };
        if (cmd.ts > lastResetTs) deps.setOverdrive(on);
        return;
      }
      case 'salvo':
      case 'landmarks':
      case 'sparks':
      case 'bombKlcc':
      case 'rebuildKlcc':
        deps.triggerFx(cmd.action);
        return;
    }
  };
}

export interface GrapeCommandDeps {
  now(): number;
  defaultTarget(): number;
  getTarget(): number;
  rearm(targetTime: number): void;
  begin(mode: 'spain' | 'fast', origin: number, opts?: { skipPrep?: boolean }): void;
  stop(): void;
}

export function createGrapeCommandHandler(deps: GrapeCommandDeps) {
  let targetTs = 0;
  let activeRunTs = 0;

  const isExpired = (mode: 'spain' | 'fast', origin: number, skipPrep: boolean) =>
    deps.now() > origin + grapeRunDuration(mode, skipPrep) + GRAPE_DONE_HOLD_MS;

  return (cmd: LiveCommand, meta: { retained?: boolean } = {}): void => {
    const retained = meta.retained === true;
    if (cmd.type === 'config') {
      if (cmd.targetTime === undefined || cmd.ts < targetTs) return;
      targetTs = cmd.ts;
      if (cmd.ts >= activeRunTs) {
        activeRunTs = cmd.ts;
        if (cmd.targetTime !== deps.getTarget()) deps.rearm(cmd.targetTime);
      }
      return;
    }
    if (cmd.type !== 'show') return;

    switch (cmd.action) {
      case 'rehearse10': {
        if (cmd.ts < targetTs) return;
        const t = cmd.ts + REHEARSE_LEAD_MS;
        if (deps.now() < t) {
          targetTs = cmd.ts;
          if (cmd.ts >= activeRunTs) {
            activeRunTs = cmd.ts;
            deps.rearm(t);
          }
        } else {
          if (retained && isExpired('spain', t, true) && deps.now() < deps.defaultTarget()) return;
          targetTs = cmd.ts;
          if (cmd.ts >= activeRunTs) {
            activeRunTs = cmd.ts;
            deps.begin('spain', t, { skipPrep: true });
          }
        }
        return;
      }
      case 'celebrate': {
        if (retained && isExpired('spain', cmd.ts, false) && deps.now() < deps.defaultTarget()) return;
        if (cmd.ts < activeRunTs) return;
        activeRunTs = cmd.ts;
        deps.begin('spain', cmd.ts);
        return;
      }
      case 'grapes36':
      case 'grapes12': {
        const mode = cmd.action === 'grapes36' ? 'spain' : 'fast';
        if (retained && isExpired(mode, cmd.ts, false) && deps.now() < deps.defaultTarget()) return;
        if (cmd.ts < activeRunTs) return;
        activeRunTs = cmd.ts;
        deps.begin(mode, cmd.ts);
        return;
      }
      case 'grapesStop': {
        if (cmd.ts < activeRunTs) return;
        activeRunTs = cmd.ts;
        deps.stop();
        return;
      }
      case 'reset': {
        if (cmd.ts < targetTs) return;
        targetTs = cmd.ts;
        if (cmd.ts >= activeRunTs) {
          activeRunTs = cmd.ts;
          deps.rearm(deps.defaultTarget());
        }
        return;
      }
    }
  };
}
