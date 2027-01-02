import { db } from '../firebaseConfig';
import { TournamentData, TournamentPairing } from '../types';
import { generateArenaPairings, isArenaFinished } from './arena';
import { endTournament } from './tournamentFirebase';
import { InitialGameStateFactory, startTournamentGame } from './tournamentGame';

// All arena pairings live in a single bucket so games from previous "rounds"
// remain linked the same way as Swiss pairings.
export const ARENA_ROUND = 1;
const LOCK_TTL_MS = 10000;

const generatePairingId = (): string =>
    Date.now().toString(36) + Math.random().toString(36).substring(2, 6);

/**
 * Runs one arena pairing cycle for a tournament. Should be called periodically
 * by the host's client while the arena is in progress:
 *  - ends the arena when the time limit or games limit is reached
 *  - pairs all currently available players
 *  - creates and starts a game for each new pairing
 *
 * A short-lived database lock ensures only one host tab/client runs a cycle
 * at a time.
 */
export const runArenaCycle = async (
    tournamentId: string,
    getInitialGameState: InitialGameStateFactory
): Promise<void> => {
    if (!db) return;

    const lockRef = db.ref(`tournaments/${tournamentId}/arenaLock`);
    const token = `${Date.now()}-${Math.random().toString(36).slice(2)}`;

    const lockResult = await lockRef.transaction((current: any) => {
        if (current && typeof current === 'object' && current.expiresAt > Date.now()) {
            return undefined;
        }
        return { token, expiresAt: Date.now() + LOCK_TTL_MS };
    });
    if (!lockResult.committed) return;

    try {
        const snap = await db.ref(`tournaments/${tournamentId}`).once('value');
        const tournament: TournamentData | null = snap.val();
        if (!tournament || tournament.status !== 'in_progress' || tournament.pairingMode !== 'arena') {
            return;
        }

        if (isArenaFinished(tournament, Date.now())) {
            await endTournament(tournamentId);
            return;
        }

        const proposals = generateArenaPairings(tournament);
        for (const proposal of proposals) {
            const pairingId = generatePairingId();
            const pairing: TournamentPairing = {
                id: pairingId,
                white: proposal.white,
                black: proposal.black,
                gameId: null,
                result: null,
                status: 'pending',
                createdAt: Date.now(),
            };

            const pairingRef = db.ref(
                `tournaments/${tournamentId}/rounds/${ARENA_ROUND}/pairings/${pairingId}`
            );

            // The pairing object itself is written as an object update (not .set)
            // so the rounds tree is created if needed.
            await pairingRef.set(pairing);

            try {
                await startTournamentGame(tournament, ARENA_ROUND, pairing, getInitialGameState);
            } catch (error) {
                console.error('Failed to start arena game:', error);
                // Don't leave both players stuck in a broken pending pairing.
                try {
                    await pairingRef.remove();
                } catch (removeError) {
                    console.error('Failed to clean up arena pairing:', removeError);
                }
            }
        }
    } finally {
        try {
            await lockRef.transaction((current: any) => {
                if (current && typeof current === 'object' && current.token === token) {
                    return null;
                }
                return undefined;
            });
        } catch (error) {
            console.error('Failed to release arena lock:', error);
        }
    }
};
