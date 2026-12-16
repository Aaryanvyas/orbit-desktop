import type { DriveTiming, DriveTimingStage } from '../../drive-types';

export type NativeTiming = { reviewMs: number; actionMs: number };

const empty = () => ({ observation: 0, planning: 0, display: 0, approval: 0, execution: 0, settle: 0 });

/** Ephemeral totals. Never accepts text, images, target names, session identities or provider details. */
export class DriveTimer {
  private readonly started: number;
  private readonly stages = empty();
  constructor(private readonly now = () => performance.now()) { this.started = now(); }

  async measure<T>(phase: DriveTimingStage, work: () => Promise<T>) {
    const begun = this.now();
    try { return await work(); }
    finally { this.stages[phase] += Math.max(0, this.now() - begun); }
  }

  native(result?: NativeTiming) {
    if (!result) return;
    this.stages.approval += result.reviewMs;
    this.stages.execution += result.actionMs;
  }

  summary(completed: number): DriveTiming {
    return { stages: { ...this.stages }, total: this.now() - this.started, completed };
  }
}

export function decodeNativeTiming(value: unknown): NativeTiming | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid Drive receipt.');
  const result = value as Record<string, unknown>;
  if (result.executed !== true) throw new Error('Invalid Drive receipt.');
  if (Object.keys(result).length === 1) return undefined;
  const ms = (number: unknown): number => {
    if (typeof number !== 'number' || !Number.isSafeInteger(number) || number < 0 || number > 35_000)
      throw new Error('Invalid Drive receipt.');
    return number;
  };
  if (Object.keys(result).length !== 3) throw new Error('Invalid Drive receipt.');
  return { reviewMs: ms(result.reviewMs), actionMs: ms(result.actionMs) };
}
