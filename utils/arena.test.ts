import { describe, expect, it } from 'vitest';
import { TournamentData, TournamentPairing, TournamentPlayer, TournamentRound } from '../types';
import {
    formatArenaCountdown,
    formatArenaTimeLimit,
    generateArenaPairings,
    ARENA_REMATCH_COOLDOWN_MS,
    getActiveArenaPairingForPlayer,
    getArenaAvailablePlayers,
    getArenaScoreDelta,
    getPlayerArenaGamesPlayed,
    isArenaFinished,
} from './arena';

const player = (playerId: string, overrides: Partial<TournamentPlayer> = {}): TournamentPlayer => ({
    playerId,
    uid: `uid-${playerId}`,
    nickname: playerId,
    score: 0,
    buchholz: 0,
    sonnebornBerger: 0,
    joinedAt: 0,
    ...overrides,
});

const pairing = (
    id: string,
    white: string,
    black: string,
    status: TournamentPairing['status'] = 'finished',
    result: TournamentPairing['result'] = '1-0'
): TournamentPairing => ({
    id,
    white,
    black,
    gameId: null,
    result,
    status,
});

const tournament = (overrides: Partial<TournamentData> = {}): TournamentData => ({
    id: 'T1',
    name: 'Arena',
    hostUid: 'uid-A',
    hostName: 'A',
    status: 'in_progress',
    timerSettings: { initialTime: 180, increment: 0 },
    currentRound: 1,
    totalRounds: 0,
    pairingMode: 'arena',
    isPrivate: false,
    isRated: true,
    createdAt: 0,
    players: {},
    rounds: {},
    ...overrides,
});

const roundOf = (pairings: TournamentPairing[]): Record<number, TournamentRound> => ({
    1: {
        pairings: Object.fromEntries(pairings.map((p) => [p.id, p])),
    },
});

describe('arena scoring', () => {
    it('uses 2-1-0 scoring for arena tournaments', () => {
        expect(getArenaScoreDelta('1-0', true)).toEqual({ white: 2, black: 0 });
        expect(getArenaScoreDelta('0-1', true)).toEqual({ white: 0, black: 2 });
        expect(getArenaScoreDelta('0.5-0.5', true)).toEqual({ white: 1, black: 1 });
    });

    it('keeps 1-0.5-0 scoring for non-arena tournaments', () => {
        expect(getArenaScoreDelta('1-0', false)).toEqual({ white: 1, black: 0 });
        expect(getArenaScoreDelta('0.5-0.5', false)).toEqual({ white: 0.5, black: 0.5 });
    });
});

describe('arena game counts and availability', () => {
    it('counts only finished real games', () => {
        const rounds = roundOf([
            pairing('p1', 'A', 'B', 'finished'),
            pairing('p2', 'A', 'C', 'playing', null),
            pairing('p3', 'A', 'BYE', 'finished', '1-0'),
        ]);
        expect(getPlayerArenaGamesPlayed(rounds, 'A')).toBe(1);
        expect(getPlayerArenaGamesPlayed(rounds, 'B')).toBe(1);
        expect(getPlayerArenaGamesPlayed(rounds, 'C')).toBe(0);
    });

    it('excludes withdrawn, busy, and maxed-out players from availability', () => {
        const rounds = roundOf([
            pairing('p1', 'A', 'B', 'playing', null),
            pairing('p2', 'C', 'D', 'finished'),
        ]);
        const t = tournament({
            arenaMaxGames: 1,
            rounds,
            players: {
                A: player('A'),
                B: player('B'),
                C: player('C'),
                D: player('D'),
                E: player('E', { withdrawn: true }),
            },
        });
        // C and D already reached the 1-game limit; A and B are busy; E withdrew.
        expect(getArenaAvailablePlayers(t)).toEqual([]);
    });

    it('finds the active pairing for a player', () => {
        const rounds = roundOf([
            pairing('p1', 'A', 'B', 'finished'),
            pairing('p2', 'A', 'C', 'playing', null),
        ]);
        expect(getActiveArenaPairingForPlayer(rounds, 'A')?.id).toBe('p2');
        expect(getActiveArenaPairingForPlayer(rounds, 'B')).toBeNull();
    });
});

describe('isArenaFinished', () => {
    it('finishes when the timer runs out', () => {
        const t = tournament({ arenaEndsAt: 1000 });
        expect(isArenaFinished(t, 999)).toBe(false);
        expect(isArenaFinished(t, 1000)).toBe(true);
    });

    it('finishes when a player completes the games limit', () => {
        const t = tournament({
            arenaMaxGames: 2,
            players: { A: player('A'), B: player('B') },
            rounds: roundOf([
                pairing('p1', 'A', 'B', 'finished'),
                pairing('p2', 'B', 'A', 'finished'),
            ]),
        });
        expect(isArenaFinished(t, 0)).toBe(true);
    });

    it('does not report finished for a lobby or non-arena tournament', () => {
        expect(isArenaFinished(tournament({ status: 'lobby', arenaEndsAt: 0 }), 1000)).toBe(false);
        expect(isArenaFinished(tournament({ pairingMode: 'swiss', arenaEndsAt: 0 }), 1000)).toBe(false);
    });
});

describe('generateArenaPairings', () => {
    it('pairs available players by score and leaves an odd player waiting', () => {
        const t = tournament({
            players: {
                A: player('A', { score: 4 }),
                B: player('B', { score: 2 }),
                C: player('C', { score: 2 }),
            },
        });
        const pairings = generateArenaPairings(t);
        expect(pairings).toEqual([{ white: 'A', black: 'B' }]);
    });

    it('avoids rematches when a fresh opponent is available', () => {
        const t = tournament({
            players: {
                A: player('A', { score: 2 }),
                B: player('B', { score: 2 }),
                C: player('C', { score: 0 }),
            },
            rounds: roundOf([pairing('p1', 'A', 'B', 'finished')]),
        });
        const pairings = generateArenaPairings(t);
        expect(pairings).toHaveLength(1);
        expect(new Set([pairings[0].white, pairings[0].black])).toEqual(new Set(['A', 'C']));
    });

    it('puts a finished opponent pair on cooldown, but still pairs them with others', () => {
        const recentRematch = { ...pairing('p1', 'A', 'B'), finishedAt: 1_000 };
        const t = tournament({
            players: {
                A: player('A'),
                B: player('B'),
                C: player('C'),
            },
            rounds: roundOf([recentRematch]),
        });

        const proposals = generateArenaPairings(t, 1_000 + ARENA_REMATCH_COOLDOWN_MS - 1);
        expect(proposals).toHaveLength(1);
        expect(new Set([proposals[0].white, proposals[0].black])).toEqual(new Set(['A', 'C']));
    });

    it('allows the same pair again once the cooldown expires', () => {
        const recentRematch = { ...pairing('p1', 'A', 'B'), finishedAt: 1_000 };
        const t = tournament({
            players: { A: player('A'), B: player('B') },
            rounds: roundOf([recentRematch]),
        });

        expect(generateArenaPairings(t, 1_000 + ARENA_REMATCH_COOLDOWN_MS)).toHaveLength(1);
    });

    it('balances colors using previous games', () => {
        const t = tournament({
            players: {
                A: player('A', { score: 2 }),
                B: player('B', { score: 0 }),
            },
            // A already played White once, B has no games yet.
            rounds: roundOf([pairing('p1', 'A', 'C', 'finished')]),
        });
        const pairings = generateArenaPairings(t);
        expect(pairings).toEqual([{ white: 'B', black: 'A' }]);
    });

    it('does not pair players already in an active game', () => {
        const t = tournament({
            players: {
                A: player('A'),
                B: player('B'),
                C: player('C'),
                D: player('D'),
            },
            rounds: roundOf([pairing('p1', 'A', 'B', 'playing', null)]),
        });
        const pairings = generateArenaPairings(t);
        expect(pairings).toHaveLength(1);
        expect(new Set([pairings[0].white, pairings[0].black])).toEqual(new Set(['C', 'D']));
    });

    it('returns no pairings when fewer than two players are available', () => {
        const t = tournament({
            players: { A: player('A'), B: player('B', { withdrawn: true }) },
        });
        expect(generateArenaPairings(t)).toEqual([]);
    });
});

describe('arena formatting helpers', () => {
    it('formats the limit', () => {
        expect(formatArenaTimeLimit({ arenaDurationMinutes: 20 })).toBe('20 min');
        expect(formatArenaTimeLimit({ arenaMaxGames: 5 })).toBe('First to 5 games');
        expect(formatArenaTimeLimit({})).toBe('Arena');
    });

    it('formats the countdown', () => {
        expect(formatArenaCountdown(0)).toBe('0:00');
        expect(formatArenaCountdown(61_000)).toBe('1:01');
        expect(formatArenaCountdown(3_661_000)).toBe('1:01:01');
    });
});
