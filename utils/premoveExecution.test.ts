import { afterEach, describe, expect, it, vi } from 'vitest';
import { Color, GameState } from '../types';
import {
    advanceGameSession,
    cancelScheduledPremove,
    schedulePremoveExecution,
    withoutPlayerPremove,
} from './premoveExecution';

const makeTimerRef = () => ({ current: null as ReturnType<typeof setTimeout> | null });
const makeSessionRef = () => ({ current: 0 });

afterEach(() => {
    vi.useRealTimers();
});

describe('premove execution scheduling', () => {
    it('runs the callback after the delay and clears the timer ref', () => {
        vi.useFakeTimers();
        const timerRef = makeTimerRef();
        const sessionRef = makeSessionRef();
        const callback = vi.fn();

        schedulePremoveExecution(timerRef, sessionRef, 100, callback);

        vi.advanceTimersByTime(99);
        expect(callback).not.toHaveBeenCalled();
        expect(timerRef.current).not.toBeNull();

        vi.advanceTimersByTime(1);
        expect(callback).toHaveBeenCalledTimes(1);
        expect(timerRef.current).toBeNull();
    });

    it('replaces an already pending premove execution instead of stacking timers', () => {
        vi.useFakeTimers();
        const timerRef = makeTimerRef();
        const sessionRef = makeSessionRef();
        const first = vi.fn();
        const second = vi.fn();

        schedulePremoveExecution(timerRef, sessionRef, 100, first);
        vi.advanceTimersByTime(50);
        schedulePremoveExecution(timerRef, sessionRef, 100, second);

        vi.advanceTimersByTime(99);
        expect(first).not.toHaveBeenCalled();
        expect(second).not.toHaveBeenCalled();

        vi.advanceTimersByTime(1);
        expect(first).not.toHaveBeenCalled();
        expect(second).toHaveBeenCalledTimes(1);
    });

    it('cancels a pending premove execution', () => {
        vi.useFakeTimers();
        const timerRef = makeTimerRef();
        const sessionRef = makeSessionRef();
        const callback = vi.fn();

        schedulePremoveExecution(timerRef, sessionRef, 100, callback);
        cancelScheduledPremove(timerRef);

        vi.advanceTimersByTime(1000);
        expect(callback).not.toHaveBeenCalled();
        expect(timerRef.current).toBeNull();
    });

    it('drops a callback that belongs to a previous game session', () => {
        vi.useFakeTimers();
        const timerRef = makeTimerRef();
        const sessionRef = makeSessionRef();
        const callback = vi.fn();

        schedulePremoveExecution(timerRef, sessionRef, 100, callback);
        sessionRef.current += 1;

        vi.advanceTimersByTime(1000);
        expect(callback).not.toHaveBeenCalled();
    });

    it('advancing the game session invalidates and cancels pending work', () => {
        vi.useFakeTimers();
        const timerRef = makeTimerRef();
        const sessionRef = makeSessionRef();
        const callback = vi.fn();

        schedulePremoveExecution(timerRef, sessionRef, 100, callback);
        const session = advanceGameSession(sessionRef, timerRef);

        expect(session).toBe(1);
        expect(timerRef.current).toBeNull();
        vi.advanceTimersByTime(1000);
        expect(callback).not.toHaveBeenCalled();
    });
});

describe('withoutPlayerPremove', () => {
    const stateWithPremoves = {
        premoves: {
            [Color.White]: { from: { row: 6, col: 4 }, to: { row: 4, col: 4 }, isForcePower: false },
            [Color.Black]: { from: { row: 1, col: 4 }, to: { row: 3, col: 4 }, isForcePower: false },
        },
    } as unknown as GameState;

    it("removes only the given player's premove", () => {
        const result = withoutPlayerPremove(stateWithPremoves, Color.White);

        expect(result).not.toBe(stateWithPremoves);
        expect(result.premoves[Color.White]).toBeUndefined();
        expect(result.premoves[Color.Black]).toEqual(stateWithPremoves.premoves[Color.Black]);
        // Original snapshot must not be mutated.
        expect(stateWithPremoves.premoves[Color.White]).toBeDefined();
    });

    it('returns the same state when there is nothing to remove', () => {
        const withoutWhite = withoutPlayerPremove(stateWithPremoves, Color.White);
        expect(withoutPlayerPremove(withoutWhite, Color.White)).toBe(withoutWhite);
        expect(withoutPlayerPremove(stateWithPremoves, null)).toBe(stateWithPremoves);
    });
});
