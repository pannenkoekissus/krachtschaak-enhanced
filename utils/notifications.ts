export const ONE_HOUR_MS = 60 * 60 * 1000;

export const notificationKeys = {
    tournament: (tournamentId: string) => `tournament:${tournamentId}`,
    turn: (gameId: string) => `turn:${gameId}`,
    directChallenge: (challengeId: string) => `direct:${challengeId}`,
    openChallenge: (gameId: string) => `open:${gameId}`,
};

export function getNotificationId(eventKey: string): number {
    // FNV-1a hash mapped to a positive Android notification id (int32 safe).
    let hash = 2166136261;
    for (let i = 0; i < eventKey.length; i++) {
        hash ^= eventKey.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return ((hash >>> 0) % 999_999_999) + 1;
}

export function getNotificationTag(eventKey: string): string {
    return `krachtschaak-${eventKey}`;
}

export type TournamentNotificationAction =
    | { type: 'none' }
    | { type: 'cancel'; eventKey: string; numericId: number }
    | { type: 'schedule'; eventKey: string; numericId: number; at: number; title: string; body: string }
    | { type: 'show'; eventKey: string; numericId: number; title: string; body: string };

export interface TournamentNotificationDecisionInput {
    id: string;
    name: string;
    notificationTime: number;
    timeUntilStart: number;
    shouldNotify: boolean;
    now: number;
    scheduledAt: number | null;
    alreadyNotified: boolean;
    canScheduleLocal: boolean;
}

export interface TournamentNotificationDecision {
    action: TournamentNotificationAction;
    nextScheduledAt: number | null;
    nextNotified: boolean;
}

export function decideTournamentNotification(
    input: TournamentNotificationDecisionInput
): TournamentNotificationDecision {
    const {
        id,
        name,
        notificationTime,
        timeUntilStart,
        shouldNotify,
        now,
        scheduledAt,
        alreadyNotified,
        canScheduleLocal,
    } = input;

    const eventKey = notificationKeys.tournament(id);
    const numericId = getNotificationId(eventKey);
    const title = 'Tournament Starting Soon!';
    const body = `${name} is starting in less than 1 hour.`;

    if (!shouldNotify) {
        if (scheduledAt !== null) {
            return {
                action: { type: 'cancel', eventKey, numericId },
                nextScheduledAt: null,
                nextNotified: false,
            };
        }
        return {
            action: { type: 'none' },
            nextScheduledAt: null,
            nextNotified: false,
        };
    }

    if (notificationTime > now) {
        // More than an hour before start: pre-schedule on Capacitor if possible.
        if (canScheduleLocal) {
            if (scheduledAt === null || Math.abs(scheduledAt - notificationTime) > 5000) {
                return {
                    action: {
                        type: 'schedule',
                        eventKey,
                        numericId,
                        at: notificationTime,
                        title,
                        body,
                    },
                    nextScheduledAt: notificationTime,
                    nextNotified: true,
                };
            }
            // Already scheduled for this exact start time.
            return {
                action: { type: 'none' },
                nextScheduledAt: scheduledAt,
                nextNotified: true,
            };
        }

        if (scheduledAt !== null) {
            return {
                action: { type: 'cancel', eventKey, numericId },
                nextScheduledAt: null,
                nextNotified: false,
            };
        }
        return {
            action: { type: 'none' },
            nextScheduledAt: null,
            nextNotified: false,
        };
    }

    if (timeUntilStart > 0 && timeUntilStart <= ONE_HOUR_MS) {
        // The pre-scheduled notification for this exact start time already covers
        // this window. Clear the bookkeeping and do not send a second notification.
        const matchesScheduled = scheduledAt !== null && Math.abs(scheduledAt - notificationTime) <= 5000;
        if (matchesScheduled) {
            return {
                action: { type: 'none' },
                nextScheduledAt: null,
                nextNotified: true,
            };
        }

        // A notification was already sent immediately for this tournament.
        if (alreadyNotified && scheduledAt === null) {
            return {
                action: { type: 'none' },
                nextScheduledAt: null,
                nextNotified: true,
            };
        }

        // No scheduled notification covers this start time (or the start time
        // changed, making the old schedule stale): send it now.
        return {
            action: {
                type: 'show',
                eventKey,
                numericId,
                title,
                body,
            },
            nextScheduledAt: null,
            nextNotified: true,
        };
    }

    // Tournament already started; nothing to notify.
    return {
        action: { type: 'none' },
        nextScheduledAt: null,
        nextNotified: alreadyNotified,
    };
}
