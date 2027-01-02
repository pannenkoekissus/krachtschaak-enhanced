import { Color, GameState } from '../types';

export type PremoveTimerHandle = ReturnType<typeof setTimeout>;

export interface TimerRef<T> {
    current: T | null;
}

export interface CounterRef {
    current: number;
}

export const cancelScheduledPremove = (timerRef: TimerRef<PremoveTimerHandle>): void => {
    if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
    }
};

/**
 * Invalidates every in-flight async callback from the previous game session and
 * cancels any queued premove execution.
 */
export const advanceGameSession = (
    sessionRef: CounterRef,
    timerRef: TimerRef<PremoveTimerHandle>
): number => {
    sessionRef.current += 1;
    cancelScheduledPremove(timerRef);
    return sessionRef.current;
};

/**
 * Schedules a premove execution. Only one timer may be pending at a time, and
 * the callback is dropped if the game session changed before it fired (for
 * example, the user switched to another game).
 */
export const schedulePremoveExecution = (
    timerRef: TimerRef<PremoveTimerHandle>,
    sessionRef: CounterRef,
    delayMs: number,
    callback: () => void
): void => {
    cancelScheduledPremove(timerRef);
    const scheduledSession = sessionRef.current;

    timerRef.current = setTimeout(() => {
        timerRef.current = null;
        if (sessionRef.current !== scheduledSession) return;
        callback();
    }, delayMs);
};

/**
 * Removes the given player's premove from a state snapshot. Used when a premove
 * is consumed so a stale snapshot cannot restore and re-execute it.
 */
export const withoutPlayerPremove = (state: GameState, color: Color | null): GameState => {
    if (!color || !state.premoves?.[color]) return state;

    const premoves = { ...state.premoves };
    delete premoves[color];
    return { ...state, premoves };
};
