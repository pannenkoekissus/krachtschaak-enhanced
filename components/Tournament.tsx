import React, { useState, useEffect, useRef } from 'react';
import { db, auth } from '../firebaseConfig';
import {
    TournamentData, TournamentPlayer, TournamentPairing, TournamentRound,
    TimerSettings, PairingMode, Color, GameState, PairingResult
} from '../types';
import {
    createTournament, joinTournament, removePlayer,
    startTournament, startArenaTournament, endTournament, deleteTournament, setPairings, updatePairing, deletePairing, clearAllPairings,
    updatePlayerScore, advanceRound, getTournament,
    listActiveTournaments, listTournamentHistory, generateSwissPairings, recalculateTiebreaks,
    toggleHostParticipation, listPublicTournamentHistory, updateTournamentDetails, unwithdrawPlayer
} from '../utils/tournamentFirebase';
import {
    formatArenaCountdown, formatArenaTimeLimit, getAllPairings, getArenaScoreDelta,
} from '../utils/arena';
import { startTournamentGame } from '../utils/tournamentGame';
import { fenToBoard } from '../utils/game';
import Board from './Board';

interface TournamentProps {
    userId: string;
    displayName: string;
    onBack: () => void;
    onGameStart: (gameId: string, playerColor: Color) => void;
    onSpectate: (gameId: string) => void;
    getInitialGameState: (mode: 'online_playing', settings: TimerSettings, dontLoad: boolean, isRated: boolean) => GameState;
    myRatings: any;
    activeTournamentId?: string | null;
    dismissedGameId: string | null;
    onTournamentJoined: (id: string | null) => void;
    onViewPosition?: (kFen: string) => void;
}

type TournamentView = 'list' | 'create' | 'lobby' | 'in_progress' | 'finished';
type ListTab = 'my_active' | 'active' | 'history' | 'public_history';

const Tournament: React.FC<TournamentProps> = ({
    userId, displayName, onBack, onGameStart, getInitialGameState, myRatings,
    activeTournamentId, dismissedGameId, onTournamentJoined, onSpectate, onViewPosition
}) => {
    const [view, setView] = useState<TournamentView>('list');
    const [tournaments, setTournaments] = useState<TournamentData[]>([]);
    const [history, setHistory] = useState<TournamentData[]>([]);
    const [publicHistory, setPublicHistory] = useState<TournamentData[]>([]);
    const [listTab, setListTab] = useState<ListTab>('active');
    const [searchQuery, setSearchQuery] = useState('');
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    // Create form
    const [createName, setCreateName] = useState('');
    const [createPairingMode, setCreatePairingMode] = useState<PairingMode>('swiss');
    const [createRounds, setCreateRounds] = useState('3');
    const [createArenaLimitType, setCreateArenaLimitType] = useState<'duration' | 'games'>('duration');
    const [createArenaDurationMinutes, setCreateArenaDurationMinutes] = useState('20');
    const [createArenaMaxGames, setCreateArenaMaxGames] = useState('5');
    const [createBaseMinutes, setCreateBaseMinutes] = useState('10');
    const [createIncrement, setCreateIncrement] = useState('0');
    const [createDaysPerMove, setCreateDaysPerMove] = useState('1');
    const [createTimeControlType, setCreateTimeControlType] = useState<'realtime' | 'daily'>('realtime');
    const [hostParticipates, setHostParticipates] = useState(true);
    const [createIsPrivate, setCreateIsPrivate] = useState(false);
    const [createIsRated, setCreateIsRated] = useState(true);
    const [createShowPowerPieces, setCreateShowPowerPieces] = useState(true);
    const [createShowPowerRings, setCreateShowPowerRings] = useState(true);
    const [createShowOriginalType, setCreateShowOriginalType] = useState(true);
    const [createFlags, setCreateFlags] = useState('');
    const [createExpectedStartDate, setCreateExpectedStartDate] = useState('');
    const [createTimezone, setCreateTimezone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone);
    const [createKFen, setCreateKFen] = useState('');

    // Join
    const [joinCode, setJoinCode] = useState('');

    // Arena countdown tick
    const [arenaNow, setArenaNow] = useState<number>(() => Date.now());

    // Active tournament
    const [activeTournament, setActiveTournament] = useState<TournamentData | null>(null);
    const [myPlayerId, setMyPlayerId] = useState<string | null>(null);
    const listenerRef = useRef<any>(null);

    // Manual pairing state
    const [manualWhite, setManualWhite] = useState<string>('');
    const [manualBlack, setManualBlack] = useState<string>('');

    // Editing tournament state
    const [isEditingSettings, setIsEditingSettings] = useState(false);
    const [editName, setEditName] = useState('');
    const [editExpectedStartDate, setEditExpectedStartDate] = useState('');
    const [editTimezone, setEditTimezone] = useState('');
    const [editFlags, setEditFlags] = useState('');
    const [editKFen, setEditKFen] = useState('');

    // Position preview modal state
    const [previewKFenModal, setPreviewKFenModal] = useState<{ kFen: string; title: string } | null>(null);
    const [copiedKFen, setCopiedKFen] = useState(false);

    const isCreateKFenValid = React.useMemo(() => {
        if (!createKFen.trim()) return true;
        const res = fenToBoard(createKFen.trim());
        return !!(res && res.board);
    }, [createKFen]);

    const isEditKFenValid = React.useMemo(() => {
        if (!editKFen.trim()) return true;
        const res = fenToBoard(editKFen.trim());
        return !!(res && res.board);
    }, [editKFen]);

    useEffect(() => {
        if (activeTournament) {
            setEditName(activeTournament.name || '');
            setEditExpectedStartDate(activeTournament.expectedStartDate || '');
            setEditTimezone(activeTournament.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone);
            setEditFlags(activeTournament.flags ? activeTournament.flags.join(', ') : '');
            setEditKFen(activeTournament.kFen || '');
        }
    }, [activeTournament, isEditingSettings]);

    // Load tournaments list
    useEffect(() => {
        if (activeTournamentId) {
            subscribeToTournament(activeTournamentId);
            setView('lobby');
        }
        loadTournaments();
    }, [activeTournamentId, userId]);

    const loadTournaments = async () => {
        try {
            setLoading(true);
            const activeList = await listActiveTournaments(userId);
            setTournaments(activeList);

            if (userId) {
                const hist = await listTournamentHistory(userId);
                setHistory(hist);
            }
            const pubHist = await listPublicTournamentHistory();
            setPublicHistory(pubHist);
        } catch (err: any) {
            setError('Failed to load tournaments');
        } finally {
            setLoading(false);
        }
    };

    // Subscribe to tournament updates
    const subscribeToTournament = (tournamentId: string) => {
        if (listenerRef.current) {
            listenerRef.current.off();
        }
        const ref = db.ref(`tournaments/${tournamentId}`);
        ref.on('value', (snap: any) => {
            const data = snap.val();
            if (data) {
                setActiveTournament(data);
                const players = data.players || {};
                const myEntry = Object.values(players).find((p: any) => p.uid === userId);
                setMyPlayerId(myEntry ? (myEntry as TournamentPlayer).playerId : null);
            } else {
                // Tournament deleted or not found
                setActiveTournament(null);
                onTournamentJoined(null);
                setView('list');
                loadTournaments();
            }
        });
        listenerRef.current = ref;
    };

    useEffect(() => {
        return () => {
            if (listenerRef.current) listenerRef.current.off();
        };
    }, []);

    const isHost = activeTournament?.hostUid === userId;
    const players = Object.values(activeTournament?.players || {}) as TournamentPlayer[];
    const myPlayer = players.find(p => p.playerId === myPlayerId);
    const isActivePlayer = !!myPlayer && !myPlayer.withdrawn;
    const isArenaTournament = activeTournament?.pairingMode === 'arena';

    // Tick the arena countdown once per second while a timed arena is running.
    useEffect(() => {
        if (!isArenaTournament || activeTournament?.status !== 'in_progress' || !activeTournament.arenaEndsAt) return;
        setArenaNow(Date.now());
        const interval = window.setInterval(() => setArenaNow(Date.now()), 1000);
        return () => window.clearInterval(interval);
    }, [isArenaTournament, activeTournament?.status, activeTournament?.arenaEndsAt, activeTournament?.id]);

    // AUTO-WARP LOGIC: Listen for pairings involving me, except the specific
    // game the player explicitly returned from.
    useEffect(() => {
        if (!activeTournament || !isActivePlayer) return;

        const currentRound = activeTournament.currentRound;
        const pairings = activeTournament.rounds?.[currentRound]?.pairings || {};

        Object.values(pairings).forEach((pairing: TournamentPairing) => {
            if (pairing.status === 'playing' && pairing.gameId && pairing.gameId !== dismissedGameId) {
                if (pairing.white === myPlayerId) {
                    onGameStart(pairing.gameId, Color.White);
                } else if (pairing.black === myPlayerId) {
                    onGameStart(pairing.gameId, Color.Black);
                }
            }
        });
    }, [dismissedGameId, activeTournament, isActivePlayer, myPlayerId, onGameStart]);

    const currentRound = activeTournament?.currentRound || 0;
    const currentRoundData = activeTournament?.rounds?.[currentRound] || null;
    const currentPairings = Object.values(currentRoundData?.pairings || {}) as TournamentPairing[];

    const getPlayerName = (playerId: string) => {
        if (playerId === 'BYE') return 'BYE';
        const p = activeTournament?.players?.[playerId];
        return p?.nickname || 'Unknown';
    };

    // Handle create
    const handleCreate = async () => {
        if (!createName.trim()) { setError('Enter a tournament name'); return; }
        if (createKFen.trim()) {
            const kRes = fenToBoard(createKFen.trim());
            if (!kRes || !kRes.board) { setError('Invalid starting K-FEN or FEN format'); return; }
        }
        try {
            setError(null);
            const baseTime = createTimeControlType === 'realtime' ? (parseFloat(createBaseMinutes) || 0) * 60 : 0;
            const inc = createTimeControlType === 'realtime' ? (parseInt(createIncrement) || 0) : 0;
            const days = createTimeControlType === 'daily' ? (parseInt(createDaysPerMove) || 1) : 0;

            const settings: TimerSettings = createTimeControlType === 'realtime'
                ? (baseTime > 0 ? { initialTime: baseTime, increment: inc } : null)
                : { daysPerMove: days };
            const rounds = createPairingMode === 'arena' ? 0 : (parseInt(createRounds) || 3);

            let arenaConfig: { durationMinutes?: number; maxGames?: number } | undefined;
            if (createPairingMode === 'arena') {
                if (createArenaLimitType === 'duration') {
                    const durationMinutes = parseInt(createArenaDurationMinutes);
                    if (!durationMinutes || durationMinutes < 1) {
                        setError('Enter a valid arena duration (at least 1 minute)');
                        return;
                    }
                    arenaConfig = { durationMinutes };
                } else {
                    const maxGames = parseInt(createArenaMaxGames);
                    if (!maxGames || maxGames < 1) {
                        setError('Enter a valid number of games (at least 1)');
                        return;
                    }
                    arenaConfig = { maxGames };
                }
            }

            let expectedStartStr = undefined;
            if (createExpectedStartDate) {
                expectedStartStr = createExpectedStartDate;
            }

            const flagsArray = createFlags.split(',').map(s => s.trim()).filter(s => s);

            const id = await createTournament(createName.trim(), userId, displayName, settings, createPairingMode, rounds, hostParticipates, {
                showPowerPieces: createShowPowerPieces,
                showPowerRings: createShowPowerRings,
                showOriginalType: createShowOriginalType
            }, createIsPrivate, createIsRated, flagsArray, expectedStartStr || null, createTimezone, createKFen.trim() || undefined, arenaConfig);
            onTournamentJoined(id);
            subscribeToTournament(id);
            setView('lobby');
        } catch (err: any) {
            setError(err.message);
        }
    };

    const handleJoin = async (tournamentId?: any) => {
        const id = (typeof tournamentId === 'string' ? tournamentId : joinCode).trim().toUpperCase();
        if (!id) { setError('Enter a tournament code'); return; }

        try {
            setError(null);
            const t = await getTournament(id);
            if (!t) { setError('Tournament not found'); return; }

            const isHostOfThis = t.hostUid === userId;
            const existing = Object.values(t.players || {}).find((p: any) => p.uid === userId) as TournamentPlayer | undefined;

            // Non-host, non-player can enter a started or finished tournament as a spectator
            // We only show an error if it's private and they don't have access (already handled by lists usually)
            // But for joining by code, we might want to check privacy.
            if (t.isPrivate && !existing && !isHostOfThis && joinCode === id) {
                // If they have the code, maybe they CAN spectate? 
                // Usually "private" implies invitation only.
            }

            // Allow anyone to enter as long as it exists (spectator mode)
            // If lobby, they should probably join as player if they aren't host.
            if (t.status === 'lobby' && !existing && !isHostOfThis) {
                await joinTournament(id, displayName, userId);
            }

            onTournamentJoined(id);
            subscribeToTournament(id);
            setView('lobby'); // The component will render the correct sub-view based on t.status
        } catch (err: any) {
            setError(err.message);
        }
    };

    // Host: start the tournament
    const handleStartTournament = async () => {
        if (!activeTournament) return;
        if (players.filter(p => !p.withdrawn).length < 2) { setError('Need at least 2 players'); return; }
        if (activeTournament.pairingMode === 'arena') {
            await startArenaTournament(activeTournament.id);
            return;
        }
        await startTournament(activeTournament.id);
        // If swiss, auto-generate round 1 pairings
        if (activeTournament.pairingMode === 'swiss') {
            const pairings = generateSwissPairings(players, {});
            await setPairings(activeTournament.id, 1, pairings);
        }
    };

    // Host: generate Swiss pairings for current round
    const handleGenerateSwiss = async () => {
        if (!activeTournament) return;
        const pairings = generateSwissPairings(players, activeTournament.rounds || {});
        await setPairings(activeTournament.id, currentRound, pairings);
    };

    const handleDeleteTournament = async () => {
        if (!activeTournament || !isHost) return;

        // Literal interpretation: "no players in it"
        // But practically, many hosts participate. We'll allow deletion if no OTHER players are present.
        const otherPlayers = players.filter(p => p.uid !== userId);
        if (otherPlayers.length > 0 && activeTournament.status !== 'lobby') {
            setError('Cannot delete tournament while other players are joined and the tournament has started');
            return;
        }

        if (window.confirm('Are you sure you want to delete this tournament?')) {
            try {
                await deleteTournament(activeTournament.id);
                if (listenerRef.current) listenerRef.current.off();
                setActiveTournament(null);
                onTournamentJoined(null);
                setView('list');
                loadTournaments();
            } catch (err: any) {
                setError(err.message);
            }
        }
    };

    const handleAddManualPairing = async () => {
        if (!activeTournament || !manualWhite || !manualBlack) return;
        const isBye = manualBlack === 'BYE' || manualBlack === 'HALF_BYE' || manualBlack === 'ZERO_BYE';
        if (!isBye && manualWhite === manualBlack) return;

        // Prevent duplicate pairing in the same round
        const alreadyPaired = currentPairings.some(p =>
            p.white === manualWhite || (!isBye && p.white === manualBlack) ||
            p.black === manualWhite || (!isBye && p.black === manualBlack)
        );
        if (alreadyPaired) { setError('One or both players are already paired in this round'); return; }

        const pairingId = Date.now().toString(36) + Math.random().toString(36).substring(2, 6);
        const result: PairingResult = manualBlack === 'BYE' ? '1-0' : (manualBlack === 'HALF_BYE' ? '0.5-0.5' : (manualBlack === 'ZERO_BYE' ? '0-1' : null));
        const newPairing: TournamentPairing = {
            id: pairingId,
            white: manualWhite,
            black: isBye ? 'BYE' : manualBlack,
            gameId: null,
            result: result,
            status: isBye ? 'finished' : 'pending'
        };

        await updatePairing(activeTournament.id, currentRound, pairingId, newPairing);

        if (isBye) {
            const scoreToAdd = manualBlack === 'BYE' ? 1 : (manualBlack === 'HALF_BYE' ? 0.5 : 0);
            if (scoreToAdd > 0) {
                await updatePlayerScore(activeTournament.id, manualWhite, scoreToAdd);
            }
            await recalculateTiebreaks(activeTournament.id);
        }

        setManualWhite('');
        setManualBlack('');
    };

    const handleDeletePairing = async (pairing: TournamentPairing) => {
        if (!activeTournament || !isHost) return;
        if (window.confirm(`Are you sure you want to delete the pairing ${getPlayerName(pairing.white)} vs ${getPlayerName(pairing.black)}?`)) {
            try {
                await deletePairing(activeTournament.id, currentRound, pairing.id);
            } catch (err: any) {
                setError(err.message);
            }
        }
    };

    const handleClearAllPairings = async () => {
        if (!activeTournament || !isHost) return;
        if (window.confirm('Are you sure you want to delete ALL pairings for this round? This will reset scores for this round.')) {
            try {
                await clearAllPairings(activeTournament.id, currentRound);
            } catch (err: any) {
                setError(err.message);
            }
        }
    };

    // Host: start a specific game
    const handleStartGame = async (pairing: TournamentPairing) => {
        if (!activeTournament || pairing.status !== 'pending') return;
        try {
            await startTournamentGame(activeTournament, currentRound, pairing, getInitialGameState, {
                localUid: userId,
                onGameStart,
            });
        } catch (err: any) {
            setError(err?.message || 'Failed to start game');
        }
    };

    // Host: start all pending games
    const handleStartAllGames = async () => {
        for (const pairing of currentPairings) {
            if (pairing.status === 'pending' && pairing.black !== 'BYE') {
                await handleStartGame(pairing);
            }
        }
    };

    // Host: set result manually
    const handleSetResult = async (pairing: TournamentPairing, result: '1-0' | '0-1' | '0.5-0.5') => {
        if (!activeTournament) return;

        await updatePairing(activeTournament.id, currentRound, pairing.id, {
            result,
            status: 'finished',
            finishedAt: Date.now()
        });

        // Update scores via a single transaction/update to ensure consistency
        const tSnap = await db.ref(`tournaments/${activeTournament.id}`).once('value');
        const tData = tSnap.val();
        if (!tData) return;

        const updates: any = {};
        const isArena = activeTournament.pairingMode === 'arena';
        const delta = getArenaScoreDelta(result, isArena);
        if (delta.white > 0 && tData.players[pairing.white]) {
            updates[`tournaments/${activeTournament.id}/players/${pairing.white}/score`] = (tData.players[pairing.white]?.score || 0) + delta.white;
        }
        if (delta.black > 0 && pairing.black !== 'BYE' && tData.players[pairing.black]) {
            updates[`tournaments/${activeTournament.id}/players/${pairing.black}/score`] = (tData.players[pairing.black]?.score || 0) + delta.black;
        }
        if (Object.keys(updates).length > 0) {
            await db.ref().update(updates);
        }

        // Recalculate tiebreaks
        await recalculateTiebreaks(activeTournament.id);
    };

    // Host: advance to next round
    const handleNextRound = async () => {
        if (!activeTournament) return;
        const nextRound = currentRound + 1;
        if (nextRound > activeTournament.totalRounds) {
            await endTournament(activeTournament.id);
            return;
        }
        await advanceRound(activeTournament.id);
        if (activeTournament.pairingMode === 'swiss') {
            // Re-fetch latest data for Swiss pairings
            const fresh = await getTournament(activeTournament.id);
            if (fresh) {
                const freshPlayers = Object.values(fresh.players || {}) as TournamentPlayer[];
                const pairings = generateSwissPairings(freshPlayers, fresh.rounds || {});
                await setPairings(activeTournament.id, nextRound, pairings);
            }
        }
    };

    // Host: end an arena tournament early
    const handleEndArena = async () => {
        if (!activeTournament || !isHost) return;
        if (!window.confirm('End this arena tournament now?')) return;
        try {
            await endTournament(activeTournament.id);
        } catch (err: any) {
            setError(err.message);
        }
    };

    // Award wins to opponents for any pending pairings involving a withdrawing/removed player
    const awardForfeitWins = async (playerId: string) => {
        if (!activeTournament) return;
        const rounds = activeTournament.rounds || {};
        for (const [roundNum, round] of Object.entries(rounds)) {
            const roundData = round as TournamentRound;
            const pairings = roundData.pairings || {};
            for (const [pairingId, pairing] of Object.entries(pairings)) {
                const p = pairing as TournamentPairing;
                const isArena = activeTournament.pairingMode === 'arena';
                const canForfeit = p.status === 'pending' || (isArena && p.status === 'starting'); // transient arena state
                if (!canForfeit) continue;
                if (p.white === playerId || p.black === playerId) {
                    const result: '1-0' | '0-1' = p.white === playerId ? '0-1' : '1-0';
                    const winnerId = p.white === playerId ? p.black : p.white;
                    if (winnerId !== 'BYE') {
                        await updatePairing(activeTournament.id, parseInt(roundNum), pairingId, {
                            result,
                            status: 'finished',
                            finishedAt: Date.now()
                        });
                        const delta = getArenaScoreDelta(result, isArena);
                        const winnerPoints = winnerId === p.white ? delta.white : delta.black;
                        if (winnerPoints > 0) {
                            await updatePlayerScore(activeTournament.id, winnerId, winnerPoints);
                        }
                        await recalculateTiebreaks(activeTournament.id);
                    }
                }
            }
        }
    };

    // Host: remove a player
    const handleRemovePlayer = async (playerId: string) => {
        if (!activeTournament) return;
        await awardForfeitWins(playerId);
        await removePlayer(activeTournament.id, playerId);
    };

    // Self: withdraw from tournament
    const handleWithdraw = async () => {
        if (!activeTournament || !myPlayerId) return;
        if (window.confirm('Are you sure you want to withdraw from this tournament?')) {
            try {
                await awardForfeitWins(myPlayerId);
                await removePlayer(activeTournament.id, myPlayerId);
                if (listenerRef.current) listenerRef.current.off();
                setActiveTournament(null);
                onTournamentJoined(null);
                setView('list');
                loadTournaments();
            } catch (err: any) {
                setError(err.message);
            }
        }
    };

    // Self: rejoin tournament after withdrawing
    const handleRejoin = async () => {
        if (!activeTournament || !myPlayerId) return;
        try {
            await unwithdrawPlayer(activeTournament.id, myPlayerId, userId);
        } catch (err: any) {
            setError(err.message);
        }
    };

    const handleSaveSettings = async () => {
        if (!activeTournament || !isHost) return;
        if (!editName.trim()) { setError('Enter a tournament name'); return; }
        if (editKFen.trim()) {
            const kRes = fenToBoard(editKFen.trim());
            if (!kRes || !kRes.board) { setError('Invalid starting K-FEN or FEN format'); return; }
        }
        try {
            setError(null);
            const flagsArray = editFlags.split(',').map(s => s.trim()).filter(s => s);
            await updateTournamentDetails(activeTournament.id, {
                name: editName.trim(),
                expectedStartDate: editExpectedStartDate || '',
                timezone: editTimezone.trim() || '',
                flags: flagsArray,
                kFen: editKFen.trim() || null
            });
            setIsEditingSettings(false);
        } catch (err: any) {
            setError(err.message);
        }
    };

    const renderPreviewModal = () => {
        if (!previewKFenModal) return null;
        const parsed = fenToBoard(previewKFenModal.kFen);
        const isValid = parsed && parsed.board;

        return (
            <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-50 flex items-center justify-center p-4">
                <div className="bg-gray-800 border border-purple-700/60 rounded-2xl w-full max-w-lg p-5 shadow-2xl relative flex flex-col items-center">
                    <button
                        onClick={() => setPreviewKFenModal(null)}
                        className="absolute top-3 right-3 text-gray-400 hover:text-white text-xl font-bold p-1"
                    >
                        ✕
                    </button>

                    <h2 className="text-lg font-bold text-transparent bg-clip-text bg-gradient-to-r from-purple-400 to-pink-400 mb-1 text-center">
                        🧩 Tournament Starting Position
                    </h2>
                    <div className="text-xs text-gray-400 mb-3 text-center font-medium">
                        {previewKFenModal.title}
                    </div>

                    {isValid ? (
                        <div className="w-full flex flex-col items-center">
                            <div className="mb-2 flex items-center gap-2">
                                <span className="text-xs text-gray-300 font-semibold">Side to move:</span>
                                <span className={`text-xs px-2 py-0.5 rounded font-bold uppercase ${parsed.turn === Color.White ? 'bg-gray-100 text-gray-900' : 'bg-gray-900 text-white border border-gray-700'}`}>
                                    {parsed.turn || 'White'}
                                </span>
                            </div>

                            <div className="w-72 h-72 sm:w-80 sm:h-80 my-2 rounded-lg overflow-hidden border-2 border-purple-600/50 shadow-xl">
                                <Board
                                    board={parsed.board}
                                    selectedPiece={null}
                                    validMoves={[]}
                                    onSquareClick={() => {}}
                                    turn={parsed.turn || Color.White}
                                    playerColor={parsed.turn || Color.White}
                                    gameMode="analysis"
                                    isInteractionDisabled={true}
                                    onPieceDragStart={() => {}}
                                    onPieceDragEnd={() => {}}
                                    onSquareDrop={() => {}}
                                    draggedPiece={null}
                                    premove={null}
                                    lastMove={null}
                                    highlightedSquares={[]}
                                    arrows={[]}
                                    onBoardMouseDown={() => {}}
                                    onBoardMouseUp={() => {}}
                                    onBoardContextMenu={(e) => e.preventDefault()}
                                    showPowerPieces={true}
                                    showPowerRings={true}
                                    showOriginalType={true}
                                />
                            </div>

                            <div className="w-full bg-gray-900/80 p-2.5 rounded-lg border border-gray-700 mt-3">
                                <div className="text-[10px] uppercase font-bold text-gray-400 mb-1">K-FEN String:</div>
                                <div className="text-xs font-mono text-purple-300 break-all select-all">{previewKFenModal.kFen}</div>
                            </div>

                            <div className="flex gap-2 w-full mt-4">
                                <button
                                    onClick={() => {
                                        navigator.clipboard.writeText(previewKFenModal.kFen);
                                        setCopiedKFen(true);
                                        setTimeout(() => setCopiedKFen(false), 2000);
                                    }}
                                    className="flex-1 py-2 bg-gray-700 hover:bg-gray-600 text-white rounded-xl text-xs font-bold transition-colors flex items-center justify-center gap-1"
                                >
                                    {copiedKFen ? '✓ Copied!' : '📋 Copy K-FEN'}
                                </button>

                                {onViewPosition && (
                                    <button
                                        onClick={() => {
                                            const kFen = previewKFenModal.kFen;
                                            setPreviewKFenModal(null);
                                            onViewPosition(kFen);
                                        }}
                                        className="flex-1 py-2 bg-purple-600 hover:bg-purple-500 text-white rounded-xl text-xs font-bold transition-colors flex items-center justify-center gap-1"
                                    >
                                        🎨 Board Editor
                                    </button>
                                )}

                                <button
                                    onClick={() => setPreviewKFenModal(null)}
                                    className="px-4 py-2 bg-gray-700 hover:bg-gray-600 text-gray-300 rounded-xl text-xs font-bold transition-colors"
                                >
                                    Close
                                </button>
                            </div>
                        </div>
                    ) : (
                        <div className="py-8 text-center text-red-400 text-sm">
                            Invalid position K-FEN data.
                        </div>
                    )}
                </div>
            </div>
        );
    };

    // Check if all pairings in current round are finished
    const allPairingsFinished = currentPairings.length > 0 && currentPairings.every(p => p.status === 'finished');
    const isLastRound = currentRound >= (activeTournament?.totalRounds || 0);

    const allPairings = activeTournament ? getAllPairings(activeTournament.rounds) : [];
    const arenaPairings = [...allPairings].sort((a, b) => {
        const aActive = a.status !== 'finished' ? 1 : 0;
        const bActive = b.status !== 'finished' ? 1 : 0;
        if (aActive !== bActive) return bActive - aActive;
        return (b.createdAt || 0) - (a.createdAt || 0);
    });
    const displayedPairings = isArenaTournament
        ? arenaPairings
        : (activeTournament?.status === 'finished' ? allPairings : currentPairings);

    // Sort players for standings
    const sortedPlayers = [...players].sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        if (b.buchholz !== a.buchholz) return b.buchholz - a.buchholz;
        if (b.sonnebornBerger !== a.sonnebornBerger) return b.sonnebornBerger - a.sonnebornBerger;
        return a.joinedAt - b.joinedAt;
    });

    // ---- RENDER ----

    // Tournament list view
    if (view === 'list') {
        return (
            <div className="min-h-screen bg-gray-900 text-white p-4">
                <div className="max-w-2xl mx-auto">
                    <div className="flex items-center justify-between mb-6">
                        <h1 className="text-3xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-yellow-400 to-orange-500">
                            🏆 Tournaments
                        </h1>
                        <button onClick={onBack} className="px-4 py-2 bg-gray-700 hover:bg-gray-600 rounded-lg font-semibold transition-colors">
                            ← Back
                        </button>
                    </div>

                    {error && (
                        <div className="mb-4 p-3 bg-red-900/50 border border-red-600 rounded-lg text-red-200 text-sm">{error}</div>
                    )}

                    {/* Your Active Tournaments Section */}
                    {(() => {
                        const myActive = tournaments.filter(t => {
                            const isHost = t.hostUid === userId;
                            const isPlayer = t.players && Object.values(t.players).some((p: any) => p.uid === userId && !p.withdrawn);
                            return (isHost || isPlayer) && t.status !== 'finished';
                        });

                        if (myActive.length === 0) return null;

                        return (
                            <div className="mb-6 p-4 bg-blue-900/20 rounded-xl border border-blue-700/50 shadow-lg">
                                <h2 className="text-xl font-bold mb-4 flex items-center gap-2">
                                    <span className="text-2xl">⚡</span> Your Active Tournaments
                                </h2>
                                <div className="space-y-3">
                                    {myActive.map(t => {
                                        const timeLabel = !t.timerSettings ? 'Unlimited' :
                                            'daysPerMove' in t.timerSettings ? `${t.timerSettings.daysPerMove}d / move` :
                                                `${t.timerSettings.initialTime / 60}m + ${t.timerSettings.increment}s`;
                                        return (
                                            <div
                                                key={t.id}
                                                onClick={() => handleJoin(t.id)}
                                                className="p-3 bg-gray-800 hover:bg-gray-750 rounded-lg border border-gray-700 transition-all cursor-pointer group flex justify-between items-center"
                                            >
                                                <div>
                                                    <h3 className="font-bold group-hover:text-blue-400 transition-colors flex items-center gap-2">
                                                        {t.name}
                                                        {t.kFen && (
                                                            <span className="text-[10px] bg-purple-900/60 text-purple-300 border border-purple-600/50 px-1.5 py-0.5 rounded font-normal">
                                                                🧩 Custom K-FEN
                                                            </span>
                                                        )}
                                                    </h3>
                                                    <div className="text-xs text-gray-400">
                                                        {t.pairingMode === 'arena'
                                                            ? `Arena • ${formatArenaTimeLimit(t)}`
                                                            : `Round ${t.currentRound} of ${t.totalRounds}`} • {timeLabel}
                                                    </div>
                                                </div>
                                                <div className="flex flex-col items-end gap-1">
                                                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${t.status === 'lobby' ? 'bg-green-900 text-green-400' : 'bg-blue-600 text-white'}`}>
                                                        {t.status.replace('_', ' ')}
                                                    </span>
                                                    {t.kFen && (
                                                        <button
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                setPreviewKFenModal({ kFen: t.kFen!, title: t.name });
                                                            }}
                                                            className="text-[10px] bg-purple-700 hover:bg-purple-600 text-white px-2 py-0.5 rounded flex items-center gap-1 transition-colors shadow"
                                                        >
                                                            👁️ View Position
                                                        </button>
                                                    )}
                                                    <div className="text-[10px] font-mono text-gray-500">{t.id}</div>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        );
                    })()}

                    {/* Join by code */}
                    <div className="mb-6 p-4 bg-gray-800 rounded-xl border border-gray-700">
                        <div className="flex gap-0.5 mb-6 border-b border-gray-700 pb-0 overflow-x-auto whitespace-nowrap custom-scrollbar">
                            <button
                                onClick={() => setListTab('active')}
                                className={`px-4 py-2 font-bold transition-colors ${listTab === 'active' ? 'text-yellow-500 border-b-2 border-yellow-500' : 'text-gray-400 hover:text-white'}`}
                            >
                                Public
                            </button>
                            <button
                                onClick={() => setListTab('my_active')}
                                className={`px-4 py-2 font-bold transition-colors ${listTab === 'my_active' ? 'text-yellow-500 border-b-2 border-yellow-500' : 'text-gray-400 hover:text-white'}`}
                            >
                                Joined
                            </button>
                            <button
                                onClick={() => setListTab('history')}
                                className={`px-4 py-2 font-bold transition-colors ${listTab === 'history' ? 'text-yellow-500 border-b-2 border-yellow-500' : 'text-gray-400 hover:text-white'}`}
                            >
                                My History
                            </button>
                            <button
                                onClick={() => setListTab('public_history')}
                                className={`px-4 py-2 font-bold transition-colors ${listTab === 'public_history' ? 'text-yellow-500 border-b-2 border-yellow-500' : 'text-gray-400 hover:text-white'}`}
                            >
                                Public History
                            </button>
                        </div>

                        {/* Search Bar for current tab */}
                        <div className="relative mb-5">
                            <input
                                type="text"
                                value={searchQuery}
                                onChange={e => setSearchQuery(e.target.value)}
                                placeholder={`Search in ${listTab === 'my_active' ? 'Joined' : listTab === 'active' ? 'Public' : listTab === 'history' ? 'My History' : 'Public History'}...`}
                                className="w-full pl-9 pr-9 py-2.5 bg-gray-700/80 border border-gray-600 rounded-xl text-white placeholder-gray-400 text-sm focus:outline-none focus:border-yellow-500 transition-colors shadow-inner"
                            />
                            <span className="absolute left-3 top-3 text-gray-400 text-xs">🔍</span>
                            {searchQuery && (
                                <button
                                    onClick={() => setSearchQuery('')}
                                    className="absolute right-3 top-2.5 text-gray-400 hover:text-white font-bold text-xs bg-gray-600 hover:bg-gray-500 rounded-full w-5 h-5 flex items-center justify-center transition-colors"
                                    title="Clear search"
                                >
                                    ✕
                                </button>
                            )}
                        </div>

                        {listTab === 'active' && (
                            <>
                                <h2 className="text-lg font-bold mb-3">Join Tournament</h2>
                                <div className="flex gap-2 mb-6">
                                    <input
                                        type="text"
                                        value={joinCode}
                                        onChange={e => setJoinCode(e.target.value.toUpperCase())}
                                        placeholder="Enter code (e.g. AB12CD)"
                                        className="flex-1 px-3 py-2 bg-gray-700 border border-gray-600 rounded-lg text-white placeholder-gray-400 uppercase tracking-widest text-center font-mono text-lg"
                                        maxLength={6}
                                    />
                                    <button
                                        onClick={handleJoin}
                                        className="px-6 py-2 bg-green-600 hover:bg-green-500 rounded-lg font-bold transition-colors"
                                    >
                                        Find & Join
                                    </button>
                                </div>
                            </>
                        )}

                        <div className="space-y-3">
                            {loading ? (
                                <div className="text-center py-8 text-gray-500">Loading...</div>
                            ) : (() => {
                                let list: TournamentData[] = [];
                                if (listTab === 'my_active') {
                                    list = tournaments.filter(t => {
                                        const isHost = t.hostUid === userId;
                                        const isPlayer = t.players && Object.values(t.players).some((p: any) => p.uid === userId);
                                        return isHost || isPlayer;
                                    });
                                } else if (listTab === 'active') {
                                    list = tournaments.filter(t => !t.isPrivate);
                                } else if (listTab === 'history') {
                                    list = history;
                                } else {
                                    list = publicHistory;
                                }

                                if (searchQuery.trim()) {
                                    const q = searchQuery.toLowerCase().trim();
                                    list = list.filter(t =>
                                        (t.name && t.name.toLowerCase().includes(q)) ||
                                        (t.id && t.id.toLowerCase().includes(q)) ||
                                        (t.hostName && t.hostName.toLowerCase().includes(q)) ||
                                        (t.flags && t.flags.some((f: string) => f.toLowerCase().includes(q)))
                                    );
                                }

                                if (list.length === 0) {
                                    const categoryLabel = listTab === 'my_active' ? 'joined' : listTab === 'active' ? 'public' : listTab === 'history' ? 'my history' : 'public history';
                                    return (
                                        <div className="text-center py-8 text-gray-500 italic">
                                            {searchQuery.trim()
                                                ? `No tournaments matching "${searchQuery}" in ${categoryLabel}.`
                                                : `No ${categoryLabel} tournaments found.`
                                            }
                                        </div>
                                    );
                                }

                                return list.map(t => {
                                    const timeLabel = !t.timerSettings ? 'Unlimited' :
                                        'daysPerMove' in t.timerSettings ? `${t.timerSettings.daysPerMove}d / move` :
                                            `${t.timerSettings.initialTime / 60}m + ${t.timerSettings.increment}s`;

                                    const visualTags: string[] = [];
                                    if (t.showPowerPieces !== undefined) visualTags.push(t.showPowerPieces ? '🔮 Icons' : '🚫 No Icons');
                                    if (t.showPowerRings !== undefined) visualTags.push(t.showPowerRings ? '💍 Rings' : '🚫 No Rings');
                                    if (t.showOriginalType !== undefined) visualTags.push(t.showOriginalType ? '♟ Original' : '🚫 No Original');

                                    return (
                                        <div
                                            key={t.id}
                                            onClick={() => handleJoin(t.id)}
                                            className="p-4 bg-gray-700 hover:bg-gray-600 rounded-xl border border-gray-600 transition-all cursor-pointer group"
                                        >
                                            <div className="flex justify-between items-start">
                                                <div>
                                                    <h3 className="font-bold text-lg group-hover:text-yellow-400 transition-colors">{t.name}</h3>
                                                    <div className="text-sm text-gray-400">
                                                        Host: {t.hostName} • {Object.keys(t.players || {}).length} players
                                                    </div>
                                                    <div className="text-sm text-gray-400 mt-0.5">
                                                        ⏱ {timeLabel} • {t.pairingMode === 'arena'
                                                            ? formatArenaTimeLimit(t)
                                                            : `${t.totalRounds} round${t.totalRounds !== 1 ? 's' : ''}`}
                                                        <div className="mt-1 flex gap-2 flex-wrap items-center">
                                                            <span className={`text-[10px] uppercase font-bold px-1.5 py-0.5 rounded ${t.pairingMode === 'swiss' ? 'bg-blue-900/50 text-blue-400' : t.pairingMode === 'arena' ? 'bg-emerald-900/50 text-emerald-400' : 'bg-purple-900/50 text-purple-400'}`}>
                                                                {t.pairingMode}
                                                            </span>
                                                            {t.isPrivate && <span className="text-[10px] uppercase font-bold px-1.5 py-0.5 rounded bg-amber-900/50 text-amber-500">Private</span>}
                                                            {t.isRated && <span className="text-[10px] uppercase font-bold px-1.5 py-0.5 rounded bg-green-900/50 text-green-500">Rated</span>}
                                                            {t.kFen && (
                                                                <span className="text-[10px] uppercase font-bold px-1.5 py-0.5 rounded bg-purple-900/70 text-purple-300 border border-purple-500/50 flex items-center gap-1">
                                                                    🧩 Custom K-FEN
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                    {visualTags.length > 0 && (
                                                        <div className="text-xs text-gray-500 mt-1.5">
                                                            {visualTags.join(' • ')}
                                                        </div>
                                                    )}
                                                </div>
                                                <div className="flex flex-col items-end gap-2">
                                                    <span className={`px-2 py-1 rounded text-xs font-bold ${t.status === 'lobby' ? 'bg-green-900 text-green-400' : t.status === 'in_progress' ? 'bg-blue-900 text-blue-400' : 'bg-gray-600 text-gray-300'
                                                        }`}>
                                                        {t.status.replace('_', ' ')}
                                                    </span>
                                                    {t.kFen && (
                                                        <button
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                setPreviewKFenModal({ kFen: t.kFen!, title: t.name });
                                                            }}
                                                            className="text-xs bg-purple-700 hover:bg-purple-600 text-white px-2.5 py-1 rounded-md flex items-center gap-1 transition-colors shadow"
                                                        >
                                                            👁️ View Position
                                                        </button>
                                                    )}
                                                    <div className="text-[10px] font-mono text-gray-500">{t.id}</div>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })
                            })()}
                        </div>
                    </div>

                    <p className="text-xs text-gray-400 mt-2 mb-6 text-center">
                        Private tournaments only appear for the host or if you have the join code.
                    </p>

                    {/* Create button */}
                    <button
                        onClick={() => setView('create')}
                        className="w-full py-3 bg-gradient-to-r from-yellow-600 to-orange-600 hover:from-yellow-500 hover:to-orange-500 rounded-xl text-lg font-bold transition-all transform hover:scale-[1.02] shadow-lg"
                    >
                        + Create Tournament
                    </button>
                </div>
                {renderPreviewModal()}
            </div>
        );
    }

    // Create tournament view
    if (view === 'create') {
        return (
            <div className="min-h-screen bg-gray-900 text-white p-4">
                <div className="max-w-md mx-auto">
                    <h1 className="text-3xl font-bold mb-6 text-transparent bg-clip-text bg-gradient-to-r from-yellow-400 to-orange-500">
                        Create Tournament
                    </h1>

                    {error && (
                        <div className="mb-4 p-3 bg-red-900/50 border border-red-600 rounded-lg text-red-200 text-sm">{error}</div>
                    )}

                    <div className="space-y-4">
                        <div>
                            <label className="block text-sm font-semibold text-gray-300 mb-1">Tournament Name</label>
                            <input
                                type="text"
                                value={createName}
                                onChange={e => setCreateName(e.target.value)}
                                placeholder="e.g. Friday Night Krachtschaak"
                                className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-lg text-white placeholder-gray-400"
                            />
                        </div>

                        <div>
                            <label className="block text-sm font-semibold text-gray-300 mb-1">Pairing Mode</label>
                            <div className="flex gap-2">
                                <button
                                    onClick={() => setCreatePairingMode('swiss')}
                                    className={`flex-1 py-2 rounded-lg font-bold text-sm transition-all ${createPairingMode === 'swiss' ? 'bg-yellow-600 text-white' : 'bg-gray-700 text-gray-400 hover:bg-gray-600'}`}
                                >
                                    Swiss
                                </button>
                                <button
                                    onClick={() => setCreatePairingMode('arena')}
                                    className={`flex-1 py-2 rounded-lg font-bold text-sm transition-all ${createPairingMode === 'arena' ? 'bg-yellow-600 text-white' : 'bg-gray-700 text-gray-400 hover:bg-gray-600'}`}
                                >
                                    Arena
                                </button>
                                <button
                                    onClick={() => setCreatePairingMode('manual')}
                                    className={`flex-1 py-2 rounded-lg font-bold text-sm transition-all ${createPairingMode === 'manual' ? 'bg-yellow-600 text-white' : 'bg-gray-700 text-gray-400 hover:bg-gray-600'}`}
                                >
                                    Manual
                                </button>
                            </div>
                            {createPairingMode === 'arena' && (
                                <p className="text-xs text-gray-500 mt-1">
                                    Arena: players are paired continuously as soon as they are free. Wins are worth 2 points, draws 1.
                                </p>
                            )}
                        </div>

                        {createPairingMode === 'arena' ? (
                            <div>
                                <label className="block text-sm font-semibold text-gray-300 mb-1">Arena Format</label>
                                <div className="flex gap-2 mb-2">
                                    <button
                                        onClick={() => setCreateArenaLimitType('duration')}
                                        className={`flex-1 py-1 rounded-md font-bold text-xs transition-all ${createArenaLimitType === 'duration' ? 'bg-blue-600 text-white' : 'bg-gray-700 text-gray-400 hover:bg-gray-600'}`}
                                    >
                                        Timed
                                    </button>
                                    <button
                                        onClick={() => setCreateArenaLimitType('games')}
                                        className={`flex-1 py-1 rounded-md font-bold text-xs transition-all ${createArenaLimitType === 'games' ? 'bg-blue-600 text-white' : 'bg-gray-700 text-gray-400 hover:bg-gray-600'}`}
                                    >
                                        First to N games
                                    </button>
                                </div>
                                {createArenaLimitType === 'duration' ? (
                                    <div>
                                        <label className="block text-xs text-gray-400 mb-1">Duration (minutes)</label>
                                        <input
                                            type="number"
                                            value={createArenaDurationMinutes}
                                            onChange={e => setCreateArenaDurationMinutes(e.target.value)}
                                            min="1"
                                            className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-lg text-white text-center"
                                        />
                                        <p className="text-xs text-gray-500 mt-1">
                                            The arena accepts new pairings until the timer reaches zero.
                                        </p>
                                    </div>
                                ) : (
                                    <div>
                                        <label className="block text-xs text-gray-400 mb-1">Games to finish</label>
                                        <input
                                            type="number"
                                            value={createArenaMaxGames}
                                            onChange={e => setCreateArenaMaxGames(e.target.value)}
                                            min="1"
                                            className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-lg text-white text-center"
                                        />
                                        <p className="text-xs text-gray-500 mt-1">
                                            The arena ends as soon as any player completes this many games.
                                        </p>
                                    </div>
                                )}
                            </div>
                        ) : (
                            <div>
                                <label className="block text-sm font-semibold text-gray-300 mb-1">Number of Rounds</label>
                                <input
                                    type="number"
                                    value={createRounds}
                                    onChange={e => setCreateRounds(e.target.value)}
                                    min="1"
                                    max="20"
                                    className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-lg text-white text-center"
                                />
                            </div>
                        )}

                        <div>
                            <label className="block text-sm font-semibold text-gray-300 mb-1">Time Control</label>
                            <div className="flex gap-2 mb-2">
                                <button
                                    onClick={() => setCreateTimeControlType('realtime')}
                                    className={`flex-1 py-1 rounded-md font-bold text-xs transition-all ${createTimeControlType === 'realtime' ? 'bg-blue-600 text-white' : 'bg-gray-700 text-gray-400 hover:bg-gray-600'}`}
                                >
                                    Real-time
                                </button>
                                <button
                                    onClick={() => setCreateTimeControlType('daily')}
                                    className={`flex-1 py-1 rounded-md font-bold text-xs transition-all ${createTimeControlType === 'daily' ? 'bg-blue-600 text-white' : 'bg-gray-700 text-gray-400 hover:bg-gray-600'}`}
                                >
                                    Daily
                                </button>
                            </div>

                            {createTimeControlType === 'realtime' ? (
                                <div className="flex gap-2">
                                    <div className="flex-1">
                                        <label className="block text-xs text-gray-400 mb-1">Base (min)</label>
                                        <input
                                            type="number"
                                            value={createBaseMinutes}
                                            onChange={e => setCreateBaseMinutes(e.target.value)}
                                            className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-lg text-white text-center"
                                            min="0"
                                        />
                                    </div>
                                    <div className="flex-1">
                                        <label className="block text-xs text-gray-400 mb-1">Increment (sec)</label>
                                        <input
                                            type="number"
                                            value={createIncrement}
                                            onChange={e => setCreateIncrement(e.target.value)}
                                            className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-lg text-white text-center"
                                            min="0"
                                        />
                                    </div>
                                </div>
                            ) : (
                                <div>
                                    <label className="block text-xs text-gray-400 mb-1 text-center">Days per move</label>
                                    <input
                                        type="number"
                                        value={createDaysPerMove}
                                        onChange={e => setCreateDaysPerMove(e.target.value)}
                                        className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-lg text-white text-center"
                                        min="1"
                                    />
                                </div>
                            )}
                            <p className="text-xs text-gray-500 mt-1">
                                {createTimeControlType === 'realtime' ? 'Set base to 0 for unlimited time' : 'A player loses if they do not move within this time.'}
                            </p>
                        </div>

                        <div className="flex items-center gap-2 p-2 bg-gray-800 rounded-lg">
                            <input
                                type="checkbox"
                                id="hostParticipates"
                                checked={hostParticipates}
                                onChange={e => setHostParticipates(e.target.checked)}
                                className="w-4 h-4 text-yellow-600 bg-gray-700 border-gray-600 rounded focus:ring-yellow-500"
                            />
                            <label htmlFor="hostParticipates" className="text-sm font-semibold text-gray-300">
                                Participate as player
                            </label>
                        </div>

                        <div className="flex items-center gap-2 p-2 bg-gray-800 rounded-lg">
                            <input
                                type="checkbox"
                                id="isPrivateTournament"
                                checked={createIsPrivate}
                                onChange={e => setCreateIsPrivate(e.target.checked)}
                                className="w-4 h-4 text-blue-600 bg-gray-700 border-gray-600 rounded focus:ring-blue-500"
                            />
                            <label htmlFor="isPrivateTournament" className="text-sm font-semibold text-gray-300">
                                Private Tournament (only via code)
                            </label>
                        </div>

                        <div className="flex items-center gap-2 p-2 bg-gray-800 rounded-lg">
                            <input
                                type="checkbox"
                                id="isRatedTournament"
                                checked={createIsRated}
                                onChange={e => setCreateIsRated(e.target.checked)}
                                className="w-4 h-4 text-green-600 bg-gray-700 border-gray-600 rounded focus:ring-green-500"
                            />
                            <label htmlFor="isRatedTournament" className="text-sm font-semibold text-gray-300">
                                Rated Tournament (updates player ELO/Glicko)
                            </label>
                        </div>

                        <div>
                            <label className="block text-sm font-semibold text-gray-300 mb-1">Tags / Flags (comma separated)</label>
                            <input
                                type="text"
                                value={createFlags}
                                onChange={e => setCreateFlags(e.target.value)}
                                placeholder="e.g. notifications, featured"
                                className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-lg text-white placeholder-gray-400"
                            />
                        </div>

                        <div>
                            <label className="block text-sm font-semibold text-gray-300 mb-1">Expected Start Date & Time (Optional)</label>
                            <input
                                type="datetime-local"
                                value={createExpectedStartDate}
                                onChange={e => setCreateExpectedStartDate(e.target.value)}
                                className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-lg text-white"
                            />
                        </div>

                        <div>
                            <label className="block text-sm font-semibold text-gray-300 mb-1">Timezone</label>
                            <input
                                type="text"
                                value={createTimezone}
                                onChange={e => setCreateTimezone(e.target.value)}
                                className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-lg text-white"
                            />
                        </div>

                        <div className="p-3 bg-gray-800/80 rounded-lg border border-purple-900/50 space-y-2">
                            <div className="flex justify-between items-center">
                                <label className="block text-sm font-semibold text-gray-300">
                                    🧩 Starting K-FEN / FEN (Optional)
                                </label>
                                {createKFen.trim() && (
                                    <span className={`text-xs font-bold ${isCreateKFenValid ? 'text-green-400' : 'text-red-400'}`}>
                                        {isCreateKFenValid ? '✓ Valid Position' : '❌ Invalid Format'}
                                    </span>
                                )}
                            </div>
                            <input
                                type="text"
                                value={createKFen}
                                onChange={e => setCreateKFen(e.target.value)}
                                placeholder="Paste K-FEN or FEN string or leave blank for default"
                                className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-lg text-white font-mono text-xs placeholder-gray-400 focus:outline-none focus:border-purple-500"
                            />
                            <div className="flex justify-between items-center pt-0.5">
                                <p className="text-[11px] text-gray-400">
                                    All tournament games will start from this position.
                                </p>
                                {createKFen.trim() && isCreateKFenValid && (
                                    <button
                                        type="button"
                                        onClick={() => setPreviewKFenModal({ kFen: createKFen.trim(), title: createName || 'New Tournament' })}
                                        className="text-xs text-purple-400 hover:text-purple-300 font-bold underline flex items-center gap-1"
                                    >
                                        👁️ Preview Board
                                    </button>
                                )}
                            </div>
                        </div>

                        <div className="bg-gray-800 p-3 rounded-lg space-y-2 border border-yellow-900/30">
                            <p className="text-xs font-bold text-yellow-500 uppercase mb-2">Visual Settings (Enforced for all games)</p>
                            <div className="flex items-center justify-between">
                                <label className="text-sm text-gray-300">Show Power Icons</label>
                                <input type="checkbox" checked={createShowPowerPieces} onChange={e => setCreateShowPowerPieces(e.target.checked)} className="w-4 h-4 text-yellow-600 rounded" />
                            </div>
                            <div className="flex items-center justify-between">
                                <label className="text-sm text-gray-300">Show Power Rings</label>
                                <input type="checkbox" checked={createShowPowerRings} onChange={e => setCreateShowPowerRings(e.target.checked)} className="w-4 h-4 text-yellow-600 rounded" />
                            </div>
                            <div className="flex items-center justify-between">
                                <label className="text-sm text-gray-300">Show Original Piece</label>
                                <input type="checkbox" checked={createShowOriginalType} onChange={e => setCreateShowOriginalType(e.target.checked)} className="w-4 h-4 text-yellow-600 rounded" />
                            </div>
                        </div>

                        <div className="flex gap-3 pt-2">
                            <button
                                onClick={() => { setView('list'); setError(null); }}
                                className="flex-1 py-3 bg-gray-700 hover:bg-gray-600 rounded-xl font-bold transition-colors"
                            >
                                Cancel
                            </button>
                            <button
                                onClick={handleCreate}
                                className="flex-1 py-3 bg-gradient-to-r from-yellow-600 to-orange-600 hover:from-yellow-500 hover:to-orange-500 rounded-xl font-bold transition-all"
                            >
                                Create
                            </button>
                        </div>
                    </div>
                </div>
                {renderPreviewModal()}
            </div>
        );
    }

    // Tournament lobby / in-progress view
    if (view === 'lobby' && activeTournament) {
        return (
            <div className="min-h-screen bg-gray-900 text-white p-4">
                <div className="max-w-3xl mx-auto">
                    {/* Edit Settings Modal */}
                    {isEditingSettings && (
                        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                            <div className="bg-gray-800 border border-gray-700 rounded-2xl w-full max-w-md p-6 shadow-2xl relative">
                                <h2 className="text-xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-yellow-400 to-orange-500 mb-4">
                                    ⚙️ Edit Tournament Settings
                                </h2>

                                <div className="space-y-4">
                                    <div>
                                        <label className="block text-sm font-semibold text-gray-300 mb-1">Tournament Name</label>
                                        <input
                                            type="text"
                                            value={editName}
                                            onChange={e => setEditName(e.target.value)}
                                            className="w-full px-3 py-2 bg-gray-750 border border-gray-650 rounded-lg text-white placeholder-gray-400 focus:outline-none focus:border-yellow-500"
                                        />
                                    </div>

                                    <div>
                                        <label className="block text-sm font-semibold text-gray-300 mb-1">Expected Start Date & Time</label>
                                        <input
                                            type="datetime-local"
                                            value={editExpectedStartDate}
                                            onChange={e => setEditExpectedStartDate(e.target.value)}
                                            className="w-full px-3 py-2 bg-gray-755 border border-gray-650 rounded-lg text-white focus:outline-none focus:border-yellow-500"
                                        />
                                    </div>

                                    <div>
                                        <label className="block text-sm font-semibold text-gray-300 mb-1">Timezone</label>
                                        <input
                                            type="text"
                                            value={editTimezone}
                                            onChange={e => setEditTimezone(e.target.value)}
                                            className="w-full px-3 py-2 bg-gray-755 border border-gray-650 rounded-lg text-white focus:outline-none focus:border-yellow-500"
                                        />
                                    </div>

                                    <div>
                                        <label className="block text-sm font-semibold text-gray-300 mb-1">Tags / Flags (comma separated)</label>
                                        <input
                                            type="text"
                                            value={editFlags}
                                            onChange={e => setEditFlags(e.target.value)}
                                            placeholder="e.g. notifications, featured"
                                            className="w-full px-3 py-2 bg-gray-755 border border-gray-650 rounded-lg text-white placeholder-gray-400 focus:outline-none focus:border-yellow-500"
                                        />
                                    </div>

                                    <div>
                                        <div className="flex justify-between items-center mb-1">
                                            <label className="block text-sm font-semibold text-gray-300">
                                                🧩 Starting K-FEN / FEN (Optional)
                                            </label>
                                            {editKFen.trim() && (
                                                <span className={`text-xs font-bold ${isEditKFenValid ? 'text-green-400' : 'text-red-400'}`}>
                                                    {isEditKFenValid ? '✓ Valid' : '❌ Invalid'}
                                                </span>
                                            )}
                                        </div>
                                        <input
                                            type="text"
                                            value={editKFen}
                                            onChange={e => setEditKFen(e.target.value)}
                                            placeholder="Paste K-FEN or FEN string or leave blank for default"
                                            className="w-full px-3 py-2 bg-gray-755 border border-gray-650 rounded-lg text-white font-mono text-xs placeholder-gray-400 focus:outline-none focus:border-purple-500"
                                        />
                                        {editKFen.trim() && isEditKFenValid && (
                                            <button
                                                type="button"
                                                onClick={() => setPreviewKFenModal({ kFen: editKFen.trim(), title: editName || 'Edit Position' })}
                                                className="mt-1 text-xs text-purple-400 hover:text-purple-300 font-bold underline flex items-center gap-1"
                                            >
                                                👁️ Preview Position
                                            </button>
                                        )}
                                    </div>
                                </div>

                                <div className="flex gap-3 pt-6">
                                    <button
                                        onClick={() => setIsEditingSettings(false)}
                                        className="flex-1 py-2 bg-gray-700 hover:bg-gray-655 rounded-xl font-bold transition-colors"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        onClick={handleSaveSettings}
                                        className="flex-1 py-2 bg-gradient-to-r from-yellow-600 to-orange-600 hover:from-yellow-500 hover:to-orange-500 rounded-xl font-bold transition-all"
                                    >
                                        Save Changes
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Header */}
                    <div className="flex items-center justify-between mb-4">
                        <div>
                            <h1 className="text-2xl font-bold">{activeTournament.name}</h1>
                            <div className="text-sm text-gray-400">
                                Code: <span className="font-mono text-yellow-400 text-lg">{activeTournament.id}</span>
                                {activeTournament.isPrivate && (
                                    <span className="ml-2 px-2 py-0.5 bg-purple-900/50 text-purple-300 border border-purple-500/50 rounded-full text-[10px] uppercase font-bold">
                                        🔒 Private
                                    </span>
                                )}
                                {' • '}{activeTournament.pairingMode === 'swiss' ? 'Swiss' : activeTournament.pairingMode === 'arena' ? 'Arena' : 'Manual'}
                                {isArenaTournament && <> {' • '}{formatArenaTimeLimit(activeTournament)}</>}
                                {' • '}{activeTournament.timerSettings ? `${(activeTournament.timerSettings as any).initialTime / 60}+${(activeTournament.timerSettings as any).increment}` : 'Unlimited'}
                            </div>
                            {activeTournament.expectedStartDate && (
                                <div className="text-xs text-gray-300 mt-1 flex items-center gap-1">
                                    <span>📅 Scheduled:</span>
                                    <span className="font-semibold text-yellow-400">
                                        {new Date(activeTournament.expectedStartDate).toLocaleString(undefined, {
                                            dateStyle: 'medium',
                                            timeStyle: 'short'
                                        })}
                                    </span>
                                    {activeTournament.timezone && (
                                        <span className="text-gray-500 font-mono">({activeTournament.timezone})</span>
                                    )}
                                </div>
                            )}
                            {activeTournament.flags && activeTournament.flags.length > 0 && (
                                <div className="flex flex-wrap gap-1 mt-1.5">
                                    {activeTournament.flags.map((flag, idx) => (
                                        <span key={idx} className="bg-gray-800 text-gray-300 border border-gray-700 px-1.5 py-0.5 rounded text-[10px] font-semibold">
                                            🏷️ {flag}
                                        </span>
                                    ))}
                                </div>
                            )}
                            {activeTournament.kFen && (
                                <div className="mt-2.5 p-2.5 bg-purple-950/40 border border-purple-700/50 rounded-lg flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center gap-2 overflow-hidden">
                                        <span className="text-base">🧩</span>
                                        <div>
                                            <div className="text-xs font-bold text-purple-300">Custom Starting Position (K-FEN):</div>
                                            <div className="text-xs font-mono text-gray-300 truncate max-w-xs sm:max-w-md">{activeTournament.kFen}</div>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <button
                                            onClick={() => {
                                                navigator.clipboard.writeText(activeTournament.kFen!);
                                                setCopiedKFen(true);
                                                setTimeout(() => setCopiedKFen(false), 2000);
                                            }}
                                            className="text-xs bg-purple-800 hover:bg-purple-700 text-purple-200 px-2.5 py-1 rounded transition-colors font-medium"
                                        >
                                            {copiedKFen ? '✓ Copied' : '📋 Copy K-FEN'}
                                        </button>
                                        <button
                                            onClick={() => setPreviewKFenModal({ kFen: activeTournament.kFen!, title: activeTournament.name })}
                                            className="text-xs bg-purple-600 hover:bg-purple-500 text-white px-2.5 py-1 rounded font-bold transition-colors shadow flex items-center gap-1"
                                        >
                                            👁️ View Position
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                        <div className="flex gap-2">
                            {isHost && activeTournament.status !== 'finished' && (
                                <button
                                    onClick={() => setIsEditingSettings(true)}
                                    className="px-3 py-2 bg-yellow-600 hover:bg-yellow-500 text-white rounded-lg font-semibold transition-colors text-sm flex items-center gap-1"
                                >
                                    ⚙️ Edit
                                </button>
                            )}
                            {isHost && (activeTournament.status === 'lobby' || players.filter(p => p.uid !== userId).length === 0) && (
                                <button
                                    onClick={handleDeleteTournament}
                                    className="px-4 py-2 bg-red-600 hover:bg-red-500 text-white rounded-lg font-semibold transition-colors text-sm"
                                >
                                    Delete
                                </button>
                            )}
                            {isActivePlayer && activeTournament.status !== 'finished' && (
                                <button
                                    onClick={handleWithdraw}
                                    className="px-4 py-2 bg-red-900/50 hover:bg-red-800/50 text-red-200 border border-red-700/50 rounded-lg font-semibold transition-colors text-sm"
                                >
                                    Withdraw
                                </button>
                            )}
                            {myPlayerId && activeTournament.status !== 'finished' && myPlayer?.withdrawn && (
                                <button
                                    onClick={handleRejoin}
                                    className="px-4 py-2 bg-green-900/50 hover:bg-green-800/50 text-green-200 border border-green-700/50 rounded-lg font-semibold transition-colors text-sm"
                                >
                                    Rejoin
                                </button>
                            )}
                            <button
                                onClick={() => {
                                    if (listenerRef.current) listenerRef.current.off();
                                    setActiveTournament(null);
                                    onTournamentJoined(null);
                                    setView('list');
                                    loadTournaments();
                                }}
                                className="px-4 py-2 bg-gray-700 hover:bg-gray-600 rounded-lg font-semibold transition-colors"
                            >
                                ← Back
                            </button>
                        </div>
                    </div>

                    {error && (
                        <div className="mb-4 p-3 bg-red-900/50 border border-red-600 rounded-lg text-red-200 text-sm">{error}</div>
                    )}

                    {/* Status bar */}
                    <div className="mb-4 p-3 rounded-lg bg-gradient-to-r from-gray-800 to-gray-750 border border-gray-700 flex items-center justify-between">
                        <div className="flex items-center gap-3">
                            <span className={`w-3 h-3 rounded-full ${activeTournament.status === 'lobby' ? 'bg-green-500 animate-pulse' : activeTournament.status === 'in_progress' ? 'bg-yellow-500' : 'bg-gray-500'}`} />
                            <span className="font-bold capitalize">{activeTournament.status.replace('_', ' ')}</span>
                        </div>
                        {activeTournament.status === 'in_progress' && (
                            isArenaTournament ? (
                                <span className="text-sm text-gray-400">
                                    {activeTournament.arenaEndsAt
                                        ? `⏳ ${formatArenaCountdown(activeTournament.arenaEndsAt - arenaNow)} remaining`
                                        : activeTournament.arenaMaxGames
                                            ? `🏁 First to ${activeTournament.arenaMaxGames} game${activeTournament.arenaMaxGames === 1 ? '' : 's'}`
                                            : 'Arena in progress'}
                                </span>
                            ) : (
                                <span className="text-sm text-gray-400">Round {currentRound} / {activeTournament.totalRounds}</span>
                            )
                        )}
                    </div>

                    {/* LOBBY: Players list + host controls */}
                    {activeTournament.status === 'lobby' && (
                        <div className="space-y-4">
                            <div className="p-4 bg-gray-800 rounded-xl border border-gray-700">
                                <div className="flex items-center justify-between mb-3">
                                    <h2 className="text-lg font-bold">Players ({players.length})</h2>
                                    {isHost && (
                                        <button
                                            onClick={() => {
                                                toggleHostParticipation(activeTournament.id, userId, displayName, !isActivePlayer);
                                            }}
                                            className="text-xs px-2 py-1 bg-gray-700 hover:bg-gray-600 rounded border border-gray-600 font-bold transition-colors"
                                        >
                                            {isActivePlayer ? '🚶 Leave' : '🎮 Join'}
                                        </button>
                                    )}
                                </div>
                                <div className="space-y-2">
                                    {players.map(p => (
                                        <div key={p.playerId} className="flex items-center justify-between p-2 bg-gray-700 rounded-lg">
                                            <div className="flex items-center gap-2">
                                                <span className={`font-semibold ${p.withdrawn ? 'line-through text-gray-400' : ''}`}>{p.nickname}</span>
                                                {p.uid === activeTournament.hostUid && (
                                                    <span className="text-xs bg-yellow-600 px-2 py-0.5 rounded-full font-bold">HOST</span>
                                                )}
                                                {p.uid === userId && (
                                                    <span className="text-xs bg-blue-600 px-2 py-0.5 rounded-full font-bold">YOU</span>
                                                )}
                                                {p.withdrawn && (
                                                    <span className="text-xs bg-red-900/50 text-red-400 border border-red-700/50 px-2 py-0.5 rounded-full font-bold">WITHDRAWN</span>
                                                )}
                                            </div>
                                            {isHost && p.uid !== userId && !p.withdrawn && (
                                                <button
                                                    onClick={() => handleRemovePlayer(p.playerId)}
                                                    className="text-xs px-2 py-1 bg-red-700 hover:bg-red-600 rounded font-bold transition-colors"
                                                >
                                                    Remove
                                                </button>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            </div>

                            {isHost && (
                                <button
                                    onClick={handleStartTournament}
                                    disabled={players.length < 2}
                                    className="w-full py-3 bg-gradient-to-r from-green-600 to-emerald-600 hover:from-green-500 hover:to-emerald-500 rounded-xl text-lg font-bold transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                    🚀 Start Tournament ({players.length} players)
                                </button>
                            )}

                            {!isHost && (
                                <div className="text-center text-gray-400 py-4">
                                    Waiting for the host to start the tournament...
                                </div>
                            )}
                        </div>
                    )}

                    {/* IN PROGRESS */}
                    {(activeTournament.status === 'in_progress' || activeTournament.status === 'finished') && (
                        <div className="space-y-4">
                            {/* Standings */}
                            <div className="p-4 bg-gray-800 rounded-xl border border-gray-700">
                                <div className="flex justify-between items-center mb-3">
                                    <h2 className="text-lg font-bold">📊 Standings</h2>
                                    {!myPlayerId && activeTournament.status === 'in_progress' && (
                                        <button
                                            onClick={() => joinTournament(activeTournament.id, displayName, userId)}
                                            className="px-3 py-1 bg-green-600 hover:bg-green-500 text-white rounded font-bold transition-colors shadow flex items-center gap-1 text-sm"
                                        >
                                            🎮 Join Late
                                        </button>
                                    )}
                                </div>
                                <div className="overflow-x-auto">
                                    <table className="w-full text-sm">
                                        <thead>
                                            <tr className="text-gray-400 border-b border-gray-700">
                                                <th className="text-left py-2 px-2">#</th>
                                                <th className="text-left py-2 px-2">Player</th>
                                                <th className="text-center py-2 px-2">Score</th>
                                                <th className="text-center py-2 px-2">Buch.</th>
                                                <th className="text-center py-2 px-2">SB</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {sortedPlayers.map((p, i) => (
                                                <tr key={p.playerId} className={`border-b border-gray-700/50 ${p.uid === userId ? 'bg-blue-900/30' : ''} ${p.withdrawn ? 'opacity-50' : ''}`}>
                                                    <td className="py-2 px-2 font-bold text-gray-400">{i + 1}</td>
                                                    <td className="py-2 px-2 font-semibold">
                                                        <span className={p.withdrawn ? 'line-through text-gray-400' : ''}>{p.nickname}</span>
                                                        {p.uid === activeTournament.hostUid && <span className="ml-1 text-yellow-400 text-xs">👑</span>}
                                                        {p.withdrawn && <span className="ml-2 text-[10px] text-red-400 uppercase font-bold">Withdrawn</span>}
                                                    </td>
                                                    <td className="py-2 px-2 text-center font-bold text-yellow-400">{p.score}</td>
                                                    <td className="py-2 px-2 text-center text-gray-400">{p.buchholz?.toFixed(1) || '0.0'}</td>
                                                    <td className="py-2 px-2 text-center text-gray-400">{p.sonnebornBerger?.toFixed(1) || '0.0'}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </div>

                            {/* Pairings for current round or all rounds if finished */}
                            {(activeTournament.status === 'in_progress' || activeTournament.status === 'finished') && (
                                <div className="p-4 bg-gray-800 rounded-xl border border-gray-700">
                                    <h2 className="text-lg font-bold mb-3">
                                        {isArenaTournament
                                            ? 'Arena Games'
                                            : activeTournament.status === 'finished' ? 'All Pairings' : `Round ${currentRound} Pairings`}
                                    </h2>

                                    {displayedPairings.length === 0 ? (
                                        <div className="text-center text-gray-500 py-4">
                                            {isArenaTournament
                                                ? (isHost ? 'Waiting for available players to pair...' : 'Waiting for pairings...')
                                                : (isHost ? 'No pairings yet. Generate or add pairings below.' : 'Waiting for pairings...')}
                                        </div>
                                    ) : (
                                        <div className="space-y-2">
                                            {displayedPairings.map((pairing: TournamentPairing) => (
                                                <div key={pairing.id} className="p-3 bg-gray-700 rounded-lg">
                                                    <div className="flex items-center justify-between">
                                                        <div className="flex items-center gap-2 flex-1 min-w-0">
                                                            <span className="text-white">⬜</span>
                                                            <span className={`font-semibold truncate ${pairing.white === myPlayerId ? 'text-blue-400' : ''}`}>
                                                                {getPlayerName(pairing.white)}
                                                            </span>
                                                            <span className="text-gray-500 mx-1">vs</span>
                                                            <span className={`font-semibold truncate ${pairing.black === myPlayerId ? 'text-blue-400' : ''}`}>
                                                                {getPlayerName(pairing.black)}
                                                            </span>
                                                            <span className="text-gray-800">⬛</span>
                                                        </div>
                                                        <div className="flex items-center gap-2 shrink-0">
                                                            {pairing.status === 'finished' && (
                                                                <div className="flex items-center gap-2">
                                                                    <span className="text-xs font-bold px-2 py-1 bg-gray-600 rounded">
                                                                        {pairing.result}
                                                                    </span>
                                                                    {pairing.gameId && (
                                                                        <button
                                                                            onClick={() => onSpectate(pairing.gameId!)}
                                                                            className="text-xs px-2 py-1 bg-blue-900/50 hover:bg-blue-800/50 text-blue-300 border border-blue-700/50 rounded font-bold transition-colors"
                                                                        >
                                                                            View
                                                                        </button>
                                                                    )}
                                                                </div>
                                                            )}
                                                            {pairing.status === 'playing' && pairing.gameId && (
                                                                <button
                                                                    onClick={() => onSpectate(pairing.gameId!)}
                                                                    className="text-xs px-3 py-1 bg-blue-600 hover:bg-blue-500 rounded font-bold transition-colors"
                                                                >
                                                                    Spectate
                                                                </button>
                                                            )}
                                                            {pairing.status === 'pending' && pairing.black !== 'BYE' && isHost && !isArenaTournament && (
                                                                <button
                                                                    onClick={() => handleStartGame(pairing)}
                                                                    className="text-xs px-3 py-1 bg-green-600 hover:bg-green-500 rounded font-bold transition-colors"
                                                                >
                                                                    Start
                                                                </button>
                                                            )}
                                                            {(pairing.status === 'pending' || pairing.status === 'starting') && isArenaTournament && (
                                                                <span className="text-xs text-gray-300 italic">Starting...</span>
                                                            )}
                                                            {pairing.status === 'playing' && isHost && (
                                                                <div className="flex gap-1">
                                                                    <button onClick={() => handleSetResult(pairing, '1-0')} className="text-[10px] px-2 py-1 bg-gray-600 hover:bg-gray-500 rounded font-bold">1-0</button>
                                                                    <button onClick={() => handleSetResult(pairing, '0.5-0.5')} className="text-[10px] px-2 py-1 bg-gray-600 hover:bg-gray-500 rounded font-bold">½-½</button>
                                                                    <button onClick={() => handleSetResult(pairing, '0-1')} className="text-[10px] px-2 py-1 bg-gray-600 hover:bg-gray-500 rounded font-bold">0-1</button>
                                                                </div>
                                                            )}
                                                            {/* Active players can enter their own game */}
                                                            {isActivePlayer && pairing.status === 'playing' && pairing.gameId && (pairing.white === myPlayerId || pairing.black === myPlayerId) && (
                                                                <button
                                                                    onClick={() => {
                                                                        const myColor = pairing.white === myPlayerId ? Color.White : Color.Black;
                                                                        onGameStart(pairing.gameId!, myColor);
                                                                    }}
                                                                    className="text-xs px-3 py-1 bg-blue-600 hover:bg-blue-500 rounded font-bold transition-colors"
                                                                >
                                                                    Play
                                                                </button>
                                                            )}
                                                            {isHost && activeTournament.status !== 'finished' && !isArenaTournament && (
                                                                <button
                                                                    onClick={() => handleDeletePairing(pairing)}
                                                                    className="text-xs p-1 bg-red-900/30 hover:bg-red-600/50 text-red-400 rounded transition-colors ml-1"
                                                                    title="Delete Pairing"
                                                                >
                                                                    ✕
                                                                </button>
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}

                                    {/* Host controls */}
                                    {isHost && (
                                        <div className="mt-4 space-y-3 border-t border-gray-600 pt-4">
                                            {!isArenaTournament && currentPairings.length > 0 && activeTournament.status !== 'finished' && (
                                                <button
                                                    onClick={handleClearAllPairings}
                                                    className="w-full py-2 bg-red-900/50 hover:bg-red-800/50 text-red-200 border border-red-700/50 rounded-lg font-bold transition-colors text-sm mb-2"
                                                >
                                                    🗑 Clear All Pairings
                                                </button>
                                            )}

                                            {activeTournament.pairingMode === 'swiss' && currentPairings.length === 0 && (
                                                <button
                                                    onClick={handleGenerateSwiss}
                                                    className="w-full py-2 bg-yellow-600 hover:bg-yellow-500 rounded-lg font-bold transition-colors"
                                                >
                                                    🔀 Generate Swiss Pairings
                                                </button>
                                            )}

                                            {!isArenaTournament && currentPairings.length > 0 && currentPairings.some(p => p.status === 'pending' && p.black !== 'BYE') && (
                                                <button
                                                    onClick={handleStartAllGames}
                                                    className="w-full py-2 bg-green-600 hover:bg-green-500 rounded-lg font-bold transition-colors"
                                                >
                                                    ▶ Start All Games
                                                </button>
                                            )}

                                            {isArenaTournament && activeTournament.status === 'in_progress' && (
                                                <div className="space-y-2">
                                                    <div className="text-xs text-gray-400">
                                                        Players are paired automatically as soon as they are free.
                                                    </div>
                                                    <button
                                                        onClick={handleEndArena}
                                                        className="w-full py-2 bg-red-900/50 hover:bg-red-800/50 text-red-200 border border-red-700/50 rounded-lg font-bold transition-colors text-sm"
                                                    >
                                                        🏁 End Arena
                                                    </button>
                                                </div>
                                            )}

                                            {/* Manual pairing */}
                                            {activeTournament.pairingMode === 'manual' && (
                                                <div className="p-3 bg-gray-700 rounded-lg">
                                                    <div className="text-xs font-bold text-gray-400 mb-2">ADD PAIRING</div>
                                                    <div className="flex gap-2 items-end">
                                                        <div className="flex-1">
                                                            <label className="text-[10px] text-gray-400">White</label>
                                                            <select value={manualWhite} onChange={e => setManualWhite(e.target.value)} className="w-full px-2 py-1 bg-gray-600 rounded text-sm">
                                                                <option value="">Select...</option>
                                                                {players.filter(p => !p.withdrawn).map(p => <option key={p.playerId} value={p.playerId}>{p.nickname}</option>)}
                                                            </select>
                                                        </div>
                                                        <div className="text-gray-500 text-xs pb-1">vs</div>
                                                        <div className="flex-1">
                                                            <label className="text-[10px] text-gray-400">Black</label>
                                                            <select value={manualBlack} onChange={e => setManualBlack(e.target.value)} className="w-full px-2 py-1 bg-gray-600 rounded text-sm">
                                                                <option value="">Select...</option>
                                                                <option value="BYE">Full BYE (1.0 pt)</option>
                                                                <option value="HALF_BYE">Half BYE (0.5 pt)</option>
                                                                <option value="ZERO_BYE">0 point BYE (0.0 pt)</option>
                                                                {players.filter(p => !p.withdrawn && p.playerId !== manualWhite).map(p => <option key={p.playerId} value={p.playerId}>{p.nickname}</option>)}
                                                            </select>
                                                        </div>
                                                        <button
                                                            onClick={handleAddManualPairing}
                                                            disabled={!manualWhite || !manualBlack || (manualWhite === manualBlack && manualBlack !== 'BYE' && manualBlack !== 'HALF_BYE' && manualBlack !== 'ZERO_BYE')}
                                                            className="px-3 py-1 bg-blue-600 hover:bg-blue-500 rounded font-bold text-sm transition-colors disabled:opacity-50"
                                                        >
                                                            Add
                                                        </button>
                                                    </div>
                                                </div>
                                            )}

                                            {!isArenaTournament && allPairingsFinished && (
                                                <button
                                                    onClick={handleNextRound}
                                                    className={`w-full py-3 rounded-xl text-lg font-bold transition-all ${isLastRound
                                                        ? 'bg-gradient-to-r from-red-600 to-pink-600 hover:from-red-500 hover:to-pink-500'
                                                        : 'bg-gradient-to-r from-blue-600 to-purple-600 hover:from-blue-500 hover:to-purple-500'
                                                        }`}
                                                >
                                                    {isLastRound ? '🏁 Finish Tournament' : `➡ Next Round (${currentRound + 1}/${activeTournament.totalRounds})`}
                                                </button>
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* Tournament finished */}
                            {activeTournament.status === 'finished' && (
                                <div className="p-6 bg-gradient-to-br from-yellow-900/30 to-orange-900/30 rounded-xl border border-yellow-600/50 text-center">
                                    <div className="text-4xl mb-2">🏆</div>
                                    <div className="text-2xl font-bold text-yellow-400 mb-1">Tournament Complete!</div>
                                    {sortedPlayers[0] && (
                                        <div className="text-lg text-gray-300">
                                            Winner: <span className="font-bold text-white">{sortedPlayers[0].nickname}</span> ({sortedPlayers[0].score} pts)
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* Previous rounds - collapsible */}
                            {!isArenaTournament && Object.keys(activeTournament.rounds || {}).length > 0 && (
                                <details className="bg-gray-800 rounded-xl border border-gray-700">
                                    <summary className="p-4 cursor-pointer font-bold text-gray-300 hover:text-white transition-colors">
                                        📜 All Rounds ({Object.keys(activeTournament.rounds).length})
                                    </summary>
                                    <div className="px-4 pb-4 space-y-3">
                                        {Object.entries(activeTournament.rounds || {}).map(([roundNum, round]: [string, any]) => (
                                            <div key={roundNum} className="p-3 bg-gray-700 rounded-lg">
                                                <div className="text-sm font-bold text-gray-300 mb-2">Round {roundNum}</div>
                                                {Object.values((round as TournamentRound).pairings || {}).map((p: TournamentPairing) => (
                                                    <div key={p.id} className="text-sm py-1 flex items-center gap-2">
                                                        <span className={`${p.white === myPlayerId ? 'text-blue-400 font-bold' : ''}`}>{getPlayerName(p.white)}</span>
                                                        <span className="text-gray-500">vs</span>
                                                        <span className={`${p.black === myPlayerId ? 'text-blue-400 font-bold' : ''}`}>{getPlayerName(p.black)}</span>
                                                        <span className="text-xs text-gray-400 ml-auto">{p.result || '...'}</span>
                                                        {isHost && parseInt(roundNum) === currentRound && activeTournament.status !== 'finished' && (
                                                            <button
                                                                onClick={() => handleDeletePairing(p)}
                                                                className="text-[10px] p-0.5 bg-red-900/30 hover:bg-red-600/50 text-red-400 rounded transition-colors"
                                                                title="Delete Pairing"
                                                            >
                                                                ✕
                                                            </button>
                                                        )}
                                                    </div>
                                                ))}
                                            </div>
                                        ))}
                                    </div>
                                </details>
                            )}
                        </div>
                    )}
                </div>
                {renderPreviewModal()}
            </div>
        );
    }

    return null;
};

export default Tournament;
