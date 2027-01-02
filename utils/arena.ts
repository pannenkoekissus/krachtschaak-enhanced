import {
    PairingResult,
    TournamentData,
    TournamentPairing,
    TournamentPlayer,
    TournamentRound,
} from '../types';

// Arena scoring: win = 2, draw = 1, loss = 0.
export const ARENA_WIN_POINTS = 2;
export const ARENA_DRAW_POINTS = 1;
export const ARENA_REMATCH_COOLDOWN_MS = 30_000;

/**
 * Score change for a finished pairing. Arena tournaments use the classic
 * 2-1-0 scoring, while Swiss/manual tournaments keep 1-0.5-0.
 */
export const getArenaScoreDelta = (
    result: PairingResult,
    isArena: boolean
): { white: number; black: number } => {
    if (!result) return { white: 0, black: 0 };
    const winPoints = isArena ? ARENA_WIN_POINTS : 1;
    const drawPoints = isArena ? ARENA_DRAW_POINTS : 0.5;

    if (result === '1-0') return { white: winPoints, black: 0 };
    if (result === '0-1') return { white: 0, black: winPoints };
    return { white: drawPoints, black: drawPoints };
};

export const getAllPairings = (
    rounds: Record<number, TournamentRound> | undefined
): TournamentPairing[] => {
    const pairings: TournamentPairing[] = [];
    Object.values(rounds || {}).forEach((round) => {
        Object.values(round?.pairings || {}).forEach((pairing) => {
            pairings.push(pairing);
        });
    });
    return pairings;
};

const getPairingPlayerIds = (pairing: TournamentPairing): string[] => {
    if (pairing.black === 'BYE') return [pairing.white];
    return [pairing.white, pairing.black];
};

/** Number of completed games for a player (BYEs do not count as arena games). */
export const getPlayerArenaGamesPlayed = (
    rounds: Record<number, TournamentRound> | undefined,
    playerId: string
): number => {
    let count = 0;
    getAllPairings(rounds).forEach((pairing) => {
        if (pairing.status !== 'finished') return;
        if (pairing.black === 'BYE') return;
        if (pairing.white === playerId || pairing.black === playerId) count++;
    });
    return count;
};

export const getActiveArenaPairingForPlayer = (
    rounds: Record<number, TournamentRound> | undefined,
    playerId: string
): TournamentPairing | null => {
    // Statuses that mean the player is currently occupied in a pairing.
    const active = getAllPairings(rounds).filter(
        (pairing) => pairing.status !== 'finished' && getPairingPlayerIds(pairing).includes(playerId)
    );
    return active.length > 0 ? active[active.length - 1] : null;
};

/** Whether the arena should finish now (time expired or games limit reached). */
export const isArenaFinished = (tournament: TournamentData, now: number): boolean => {
    if (tournament.status !== 'in_progress' || tournament.pairingMode !== 'arena') return false;

    if (tournament.arenaEndsAt && now >= tournament.arenaEndsAt) return true;

    if (tournament.arenaMaxGames && tournament.arenaMaxGames > 0) {
        const players = Object.values(tournament.players || {});
        for (const player of players) {
            if (getPlayerArenaGamesPlayed(tournament.rounds, player.playerId) >= tournament.arenaMaxGames) {
                return true;
            }
        }
    }

    return false;
};

/** Active players that can be paired right now. */
export const getArenaAvailablePlayers = (tournament: TournamentData): TournamentPlayer[] => {
    const players = Object.values(tournament.players || {});
    const rounds = tournament.rounds || {};
    const busy = new Set<string>();

    getAllPairings(rounds).forEach((pairing) => {
        if (pairing.status === 'finished') return;
        getPairingPlayerIds(pairing).forEach((id) => busy.add(id));
    });

    return players.filter((player) => {
        if (player.withdrawn) return false;
        if (busy.has(player.playerId)) return false;
        if (tournament.arenaMaxGames && tournament.arenaMaxGames > 0) {
            if (getPlayerArenaGamesPlayed(rounds, player.playerId) >= tournament.arenaMaxGames) return false;
        }
        return true;
    });
};

export interface ArenaPairingProposal {
    white: string; // playerId
    black: string; // playerId
}

/**
 * Generate arena pairings for all currently available players.
 * Players are paired greedily by score (highest first), avoiding rematches when
 * possible and enforcing a short cooldown after the same players finish a game.
 * Colors are balanced using previous color history. Players without an eligible
 * opponent wait for the next pairing cycle.
 */
export const generateArenaPairings = (
    tournament: TournamentData,
    now = Date.now()
): ArenaPairingProposal[] => {
    const available = getArenaAvailablePlayers(tournament);
    if (available.length < 2) return [];

    const meetings: Record<string, Record<string, number>> = {};
    const lastFinishedMeetingAt: Record<string, Record<string, number>> = {};
    const colorBalance: Record<string, number> = {}; // +1 per white game, -1 per black game

    getAllPairings(tournament.rounds).forEach((pairing) => {
        if (pairing.black === 'BYE') return;
        meetings[pairing.white] = meetings[pairing.white] || {};
        meetings[pairing.black] = meetings[pairing.black] || {};
        meetings[pairing.white][pairing.black] = (meetings[pairing.white][pairing.black] || 0) + 1;
        meetings[pairing.black][pairing.white] = (meetings[pairing.black][pairing.white] || 0) + 1;
        colorBalance[pairing.white] = (colorBalance[pairing.white] || 0) + 1;
        colorBalance[pairing.black] = (colorBalance[pairing.black] || 0) - 1;

        if (pairing.status === 'finished') {
            // Legacy pairings may not have finishedAt, so use createdAt as a
            // best-effort fallback rather than letting an old record block play.
            const finishedAt = pairing.finishedAt ?? pairing.createdAt;
            if (finishedAt !== undefined) {
                lastFinishedMeetingAt[pairing.white] = lastFinishedMeetingAt[pairing.white] || {};
                lastFinishedMeetingAt[pairing.black] = lastFinishedMeetingAt[pairing.black] || {};
                lastFinishedMeetingAt[pairing.white][pairing.black] = Math.max(
                    lastFinishedMeetingAt[pairing.white][pairing.black] || 0,
                    finishedAt
                );
                lastFinishedMeetingAt[pairing.black][pairing.white] = Math.max(
                    lastFinishedMeetingAt[pairing.black][pairing.white] || 0,
                    finishedAt
                );
            }
        }
    });

    const remaining = [...available].sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        if (a.joinedAt !== b.joinedAt) return a.joinedAt - b.joinedAt;
        return a.playerId.localeCompare(b.playerId);
    });

    const proposals: ArenaPairingProposal[] = [];

    while (remaining.length >= 2) {
        const p1 = remaining.shift()!;

        let opponentIndex = -1;
        let fewestMeetings = Infinity;
        for (let i = 0; i < remaining.length; i++) {
            const p2 = remaining[i];
            const played = meetings[p1.playerId]?.[p2.playerId] || 0;
            const lastPlayedAt = lastFinishedMeetingAt[p1.playerId]?.[p2.playerId];
            if (lastPlayedAt !== undefined && now - lastPlayedAt < ARENA_REMATCH_COOLDOWN_MS) continue;
            if (played === 0) {
                // Closest score among fresh opponents (list is sorted by score).
                opponentIndex = i;
                break;
            }
            if (played < fewestMeetings) {
                fewestMeetings = played;
                opponentIndex = i;
            }
        }
        if (opponentIndex < 0) continue;

        const [p2] = remaining.splice(opponentIndex, 1);

        const bal1 = colorBalance[p1.playerId] || 0;
        const bal2 = colorBalance[p2.playerId] || 0;
        const p1GetsWhite = bal1 <= bal2;
        const white = p1GetsWhite ? p1 : p2;
        const black = p1GetsWhite ? p2 : p1;

        colorBalance[white.playerId] = (colorBalance[white.playerId] || 0) + 1;
        colorBalance[black.playerId] = (colorBalance[black.playerId] || 0) - 1;

        proposals.push({ white: white.playerId, black: black.playerId });
    }

    return proposals;
};

export const formatArenaTimeLimit = (
    tournament: Pick<TournamentData, 'arenaDurationMinutes' | 'arenaMaxGames'>
): string => {
    if (tournament.arenaMaxGames && tournament.arenaMaxGames > 0) {
        return `First to ${tournament.arenaMaxGames} game${tournament.arenaMaxGames === 1 ? '' : 's'}`;
    }
    if (tournament.arenaDurationMinutes && tournament.arenaDurationMinutes > 0) {
        return `${tournament.arenaDurationMinutes} min`;
    }
    return 'Arena';
};

export const formatArenaCountdown = (ms: number): string => {
    const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
    if (hours > 0) return `${hours}:${pad(minutes)}:${pad(seconds)}`;
    return `${minutes}:${pad(seconds)}`;
};
