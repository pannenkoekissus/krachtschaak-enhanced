import { describe, expect, it } from 'vitest';
import {
    ONE_HOUR_MS,
    decideTournamentNotification,
    getNotificationId,
    getNotificationTag,
    notificationKeys,
} from './notifications';

const NOW = 1_000_000_000;
const START = NOW + 2 * ONE_HOUR_MS;
const NOTIFICATION_TIME = START - ONE_HOUR_MS;

const baseInput = {
    id: 'tournament-1',
    name: 'Test Tournament',
    notificationTime: NOW + ONE_HOUR_MS,
    timeUntilStart: 2 * ONE_HOUR_MS,
    shouldNotify: true,
    now: NOW,
    scheduledAt: null as number | null,
    alreadyNotified: false,
    canScheduleLocal: true,
};

describe('notification keys', () => {
    it('creates stable, distinct ids within the Android int range', () => {
        const ids = [
            getNotificationId(notificationKeys.tournament('abc')),
            getNotificationId(notificationKeys.turn('abc')),
            getNotificationId(notificationKeys.directChallenge('abc')),
            getNotificationId(notificationKeys.openChallenge('abc')),
        ];

        expect(ids).toEqual(ids.map(() => expect.any(Number)));
        expect(new Set(ids).size).toBe(ids.length);
        for (const id of ids) {
            expect(Number.isInteger(id)).toBe(true);
            expect(id).toBeGreaterThan(0);
            expect(id).toBeLessThanOrEqual(999_999_999);
        }
        expect(getNotificationId(notificationKeys.tournament('abc'))).toBe(ids[0]);
    });

    it('builds tags matching the service worker prefix', () => {
        expect(getNotificationTag(notificationKeys.tournament('abc'))).toBe('krachtschaak-tournament:abc');
        expect(getNotificationTag(notificationKeys.turn('g1'))).toBe('krachtschaak-turn:g1');
    });
});

describe('decideTournamentNotification', () => {
    it('pre-schedules a future notification once', () => {
        const decision = decideTournamentNotification({
            ...baseInput,
            notificationTime: NOTIFICATION_TIME,
            timeUntilStart: 2 * ONE_HOUR_MS,
        });

        expect(decision.action.type).toBe('schedule');
        if (decision.action.type === 'schedule') {
            expect(decision.action.at).toBe(NOTIFICATION_TIME);
        }
        expect(decision.nextScheduledAt).toBe(NOTIFICATION_TIME);
        expect(decision.nextNotified).toBe(true);

        const repeat = decideTournamentNotification({
            ...baseInput,
            notificationTime: NOTIFICATION_TIME,
            timeUntilStart: 2 * ONE_HOUR_MS,
            scheduledAt: decision.nextScheduledAt,
            alreadyNotified: decision.nextNotified,
        });
        expect(repeat.action.type).toBe('none');
    });

    it('does not send a second notification when the scheduled window is reached', () => {
        const withinHour = NOW + ONE_HOUR_MS + 1000;
        const decision = decideTournamentNotification({
            ...baseInput,
            now: withinHour,
            notificationTime: NOW + ONE_HOUR_MS,
            timeUntilStart: ONE_HOUR_MS - 1000,
            scheduledAt: NOW + ONE_HOUR_MS,
            alreadyNotified: true,
        });

        expect(decision.action.type).toBe('none');
        expect(decision.nextScheduledAt).toBeNull();
        expect(decision.nextNotified).toBe(true);
    });

    it('suppresses the immediate notification for legacy pre-scheduled state', () => {
        const decision = decideTournamentNotification({
            ...baseInput,
            now: NOW + ONE_HOUR_MS + 1000,
            notificationTime: NOW + ONE_HOUR_MS,
            timeUntilStart: ONE_HOUR_MS - 1000,
            scheduledAt: NOW + ONE_HOUR_MS,
            alreadyNotified: false,
        });

        expect(decision.action.type).toBe('none');
        expect(decision.nextNotified).toBe(true);
    });

    it('shows an immediate notification once when nothing was scheduled', () => {
        const decision = decideTournamentNotification({
            ...baseInput,
            canScheduleLocal: false,
            now: NOW + ONE_HOUR_MS + 1000,
            notificationTime: NOW + ONE_HOUR_MS,
            timeUntilStart: ONE_HOUR_MS - 1000,
        });

        expect(decision.action.type).toBe('show');
        expect(decision.nextNotified).toBe(true);

        const repeat = decideTournamentNotification({
            ...baseInput,
            canScheduleLocal: false,
            now: NOW + ONE_HOUR_MS + 1000,
            notificationTime: NOW + ONE_HOUR_MS,
            timeUntilStart: ONE_HOUR_MS - 1000,
            alreadyNotified: decision.nextNotified,
        });
        expect(repeat.action.type).toBe('none');
    });

    it('reschedules when the tournament start time changes', () => {
        const newTime = NOTIFICATION_TIME + 10 * 60 * 1000;
        const decision = decideTournamentNotification({
            ...baseInput,
            notificationTime: newTime,
            timeUntilStart: 2 * ONE_HOUR_MS + 10 * 60 * 1000,
            scheduledAt: NOTIFICATION_TIME,
            alreadyNotified: true,
        });

        expect(decision.action.type).toBe('schedule');
        expect(decision.nextScheduledAt).toBe(newTime);
    });

    it('shows immediately if the start moved into the window after a stale schedule', () => {
        const decision = decideTournamentNotification({
            ...baseInput,
            now: NOW + ONE_HOUR_MS + 1000,
            notificationTime: NOW + ONE_HOUR_MS,
            timeUntilStart: ONE_HOUR_MS - 1000,
            // A schedule for a different (later) start time.
            scheduledAt: NOW + 2 * ONE_HOUR_MS,
            alreadyNotified: true,
        });

        expect(decision.action.type).toBe('show');
        expect(decision.nextScheduledAt).toBeNull();
    });

    it('cancels and resets when notification flags no longer match', () => {
        const decision = decideTournamentNotification({
            ...baseInput,
            shouldNotify: false,
            scheduledAt: NOTIFICATION_TIME,
            alreadyNotified: true,
        });

        expect(decision.action.type).toBe('cancel');
        expect(decision.nextScheduledAt).toBeNull();
        expect(decision.nextNotified).toBe(false);
    });

    it('does not schedule on web ahead of time, but still notifies in the window', () => {
        const future = decideTournamentNotification({
            ...baseInput,
            canScheduleLocal: false,
            notificationTime: NOTIFICATION_TIME,
            timeUntilStart: 2 * ONE_HOUR_MS,
        });
        expect(future.action.type).toBe('none');
        expect(future.nextNotified).toBe(false);
        expect(future.nextScheduledAt).toBeNull();

        const withinHour = decideTournamentNotification({
            ...baseInput,
            canScheduleLocal: false,
            now: NOW + ONE_HOUR_MS + 1000,
            notificationTime: NOW + ONE_HOUR_MS,
            timeUntilStart: ONE_HOUR_MS - 1000,
        });
        expect(withinHour.action.type).toBe('show');
    });

    it('cancels a stale schedule when local scheduling is no longer available', () => {
        const decision = decideTournamentNotification({
            ...baseInput,
            canScheduleLocal: false,
            notificationTime: NOTIFICATION_TIME,
            timeUntilStart: 2 * ONE_HOUR_MS,
            scheduledAt: NOTIFICATION_TIME,
            alreadyNotified: true,
        });

        expect(decision.action.type).toBe('cancel');
        expect(decision.nextScheduledAt).toBeNull();
        expect(decision.nextNotified).toBe(false);
    });
});
