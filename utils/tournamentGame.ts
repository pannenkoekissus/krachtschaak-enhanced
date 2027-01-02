import { db } from '../firebaseConfig';
import {
    Color,
    GameState,
    PlayerInfo,
    TimerSettings,
    TournamentData,
    TournamentPairing,
} from '../types';
import { fenToBoard } from './game';
import { getRatingCategory } from './ratings';

export type InitialGameStateFactory = (
    mode: 'online_playing',
    settings: TimerSettings,
    dontLoad: boolean,
    isRated: boolean
) => GameState;

/**
 * Starts the game for a tournament pairing. Uses a transaction on the pairing
 * so only a single client can create the game, then links the new game to the
 * pairing and both players' game lists.
 */
export const startTournamentGame = async (
    tournament: TournamentData,
    round: number,
    pairing: TournamentPairing,
    getInitialGameState: InitialGameStateFactory,
    options?: {
        localUid?: string;
        onGameStart?: (gameId: string, playerColor: Color) => void;
    }
): Promise<string | null> => {
    if (!pairing || pairing.status !== 'pending' || pairing.black === 'BYE') return null;

    const whitePlayer = tournament.players[pairing.white];
    const blackPlayer = tournament.players[pairing.black];
    if (!whitePlayer || !blackPlayer) return null;

    const pairingRef = db.ref(`tournaments/${tournament.id}/rounds/${round}/pairings/${pairing.id}`);

    const transaction = await pairingRef.transaction((currentPairing: TournamentPairing | null) => {
        if (!currentPairing || currentPairing.status !== 'pending') return undefined;
        return { ...currentPairing, status: 'starting' };
    });

    if (!transaction.committed || !transaction.snapshot.exists()) return null;

    try {
        const newGameRef = db.ref('games').push();
        const gameId = newGameRef.key;
        if (!gameId) throw new Error('Could not create game id');

        // Fetch actual ratings for both players
        let whiteRatings: Record<string, number> = {};
        let blackRatings: Record<string, number> = {};
        try {
            const whiteSnap = await db.ref(`userRatings/${whitePlayer.uid}/ratings`).once('value');
            const blackSnap = await db.ref(`userRatings/${blackPlayer.uid}/ratings`).once('value');
            if (whiteSnap.exists()) whiteRatings = whiteSnap.val();
            if (blackSnap.exists()) blackRatings = blackSnap.val();
        } catch (e) {
            console.error('Error fetching ratings for tournament game:', e);
        }

        const category = getRatingCategory(tournament.timerSettings);
        const initialState = getInitialGameState('online_playing', tournament.timerSettings, true, false);

        const whiteInfo: PlayerInfo = {
            uid: whitePlayer.uid,
            displayName: whitePlayer.nickname,
            disconnectTimestamp: null,
            ratings: whiteRatings as any,
        };
        const blackInfo: PlayerInfo = {
            uid: blackPlayer.uid,
            displayName: blackPlayer.nickname,
            disconnectTimestamp: null,
            ratings: blackRatings as any,
        };

        initialState.players[whitePlayer.uid] = whiteInfo;
        initialState.players[blackPlayer.uid] = blackInfo;
        initialState.playerColors = { white: whitePlayer.uid, black: blackPlayer.uid };
        initialState.status = 'playing';
        initialState.isRated = tournament.isRated ?? false;

        initialState.showPowerPieces = tournament.showPowerPieces ?? true;
        initialState.showPowerRings = tournament.showPowerRings ?? true;
        initialState.showOriginalType = tournament.showOriginalType ?? true;

        initialState.ratingCategory = category;
        initialState.initialRatings = {
            white: whiteRatings[category] ?? 1200,
            black: blackRatings[category] ?? 1200,
        };

        if (tournament.timerSettings && 'initialTime' in tournament.timerSettings) {
            initialState.turnStartTime = window.firebase.database.ServerValue.TIMESTAMP as any;
        } else if (tournament.timerSettings && 'daysPerMove' in tournament.timerSettings) {
            initialState.moveDeadline = Date.now() + tournament.timerSettings.daysPerMove * 24 * 60 * 60 * 1000;
        }

        initialState.tournamentId = tournament.id;
        initialState.tournamentRound = round;
        initialState.tournamentPairingId = pairing.id;

        if (tournament.kFen) {
            const kRes = fenToBoard(tournament.kFen);
            if (kRes && kRes.board) {
                initialState.board = kRes.board;
                initialState.turn = kRes.turn || Color.White;
                initialState.kFen = tournament.kFen;
                initialState.isRated = false; // Force non-rated if custom K-FEN
            }
        }

        await newGameRef.set(initialState);
        await db.ref(`userGames/${whitePlayer.uid}/${gameId}`).set(true);
        await db.ref(`userGames/${blackPlayer.uid}/${gameId}`).set(true);

        await pairingRef.update({
            gameId,
            status: 'playing',
        });

        if (options?.localUid && options.onGameStart) {
            if (whitePlayer.uid === options.localUid) {
                options.onGameStart(gameId, Color.White);
            } else if (blackPlayer.uid === options.localUid) {
                options.onGameStart(gameId, Color.Black);
            }
        }

        return gameId;
    } catch (error) {
        // Reset the pairing so it can be retried later.
        try {
            await pairingRef.transaction((currentPairing: TournamentPairing | null) => {
                if (!currentPairing || currentPairing.status !== 'starting') return undefined;
                return { ...currentPairing, status: 'pending' };
            });
        } catch (rollbackError) {
            console.error('Failed to roll back tournament pairing:', rollbackError);
        }
        throw error;
    }
};
