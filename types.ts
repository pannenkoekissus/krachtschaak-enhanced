
import { RatingCategory } from './utils/ratings';

export enum PieceType {
  Pawn = 'pawn',
  Rook = 'rook',
  Knight = 'knight',
  Bishop = 'bishop',
  Queen = 'queen',
  King = 'king',
}

export enum Color {
  White = 'white',
  Black = 'black',
}

export enum AutoSetting {
  Never = 'never',
  Realtime = 'realtime',
  Always = 'always',
}

export interface Piece {
  type: PieceType;
  color: Color;
  power: PieceType | null;
  originalType: PieceType;
  isKing: boolean;
  hasMoved?: boolean;
}

export type Square = Piece | null;
export type BoardState = Square[][];

export interface Position {
  row: number;
  col: number;
}

export interface Move {
  from: Position;
  to: Position;
  piece: PieceType;
  captured?: PieceType;
  promotion?: PieceType;
  notation: string;
  color: Color;
  afterPower?: PieceType | null;
  isForcePower?: boolean;
  // True only when the move ends with no power, not when a power move was used.
  powerConsumed?: boolean;
  isCastle?: boolean;
  isEnPassant?: boolean;
}

export interface ChatMessage {
  sender: string;
  text: string;
  timestamp: number;
  uid: string;
  color?: string;
}

export type GameStatus =
  | 'waiting'
  | 'playing'
  | 'checkmate'
  | 'kingCaptured'
  | 'stalemate'
  | 'promotion'
  | 'draw_threefold'
  | 'draw_fiftyMove'
  | 'draw_insufficient'
  | 'draw_agreement'
  | 'timeout'
  | 'ambiguous_en_passant'
  | 'opponent_disconnected'
  | 'resignation';

export interface PromotionData {
  from: Position;
  position: Position;
  promotingPiece: Piece;
  powerAfterPromotion: PieceType | null;
  capturedPiece?: Piece | null;
}

export type GameMode = 'menu' | 'local' | 'online_lobby' | 'online_playing' | 'online_spectating' | 'analysis' | 'board_editor' | 'analysis_manager' | 'tournament';

export type TimerSettings = { initialTime: number; increment: number; } | { daysPerMove: number; } | null;

export interface PlayerInfo {
  uid: string;
  displayName: string;
  disconnectTimestamp: number | null;
  ratings: Record<RatingCategory, number>;
  lastReadChatTimestamp?: number;
}

export interface UserInfo {
  uid: string;
  displayName: string;
  isOnline: boolean;
  ratings: Record<RatingCategory, number>;
}

// NEW: Direct Inbox Style Challenge
export interface IncomingChallenge {
  id: string;
  fromUid: string;
  fromName: string;
  fromRating: number;
  timerSettings: TimerSettings;
  ratingCategory: RatingCategory;
  isRated: boolean;
  timestamp: number;
  challengeColor?: string;
  showPowerPieces?: boolean;
  showPowerRings?: boolean;
  showOriginalType?: boolean;
  kFen?: string;
}

export interface SentChallenge {
  id: string;
  targetUid: string;
  targetName: string;
  timestamp: number;
  isRealtime: boolean;
  timerSettings: TimerSettings;
  ratingCategory: RatingCategory;
  isRated: boolean;
  challengeColor?: string;
  showPowerPieces?: boolean;
  showPowerRings?: boolean;
  showOriginalType?: boolean;
  kFen?: string;
}

export interface ActiveGameSummary {
  gameId: string;
  opponent: { uid: string, displayName: string, ratings: Record<RatingCategory, number> } | null;
  isMyTurn: boolean;
  status: GameStatus;
  timerSettings: TimerSettings;
  ratingCategory: RatingCategory;
  myColor: Color;
  moveDeadline: number | null;
  playerTimes: { white: number; black: number; } | null;
  turnStartTime: number | null;
  challengedPlayerInfo?: { uid: string, displayName: string } | null;
  isRated: boolean;
  kFen?: string;
}


// Represents a snapshot of the game state for the history and online sync
export interface GameState {
  board: BoardState;
  turn: Color;
  status: GameStatus;
  winner: string | null;
  promotionData: PromotionData | null;
  capturedPieces: Record<Color, Piece[]>;
  enPassantTarget: Position | null;
  halfmoveClock: number;
  positionHistory: Record<string, number>;
  ambiguousEnPassantData: { from: Position, to: Position } | null;
  drawOffer: Color | null;
  takebackOffer?: Color | null;
  previousState?: GameState | null;
  playerTimes: { white: number; black: number; } | null;
  turnStartTime: number | null;
  moveDeadline: number | null; // For daily games
  completedAt?: number | null;
  timerSettings: TimerSettings;
  ratingCategory: RatingCategory;
  players: { [uid: string]: PlayerInfo };
  playerColors: { white: string | null; black: string | null; };
  initialRatings: { white: number; black: number; } | null;
  isRated: boolean;
  rematchOffer: Color | null;
  nextGameId: string | null;
  ratingChange: { white: number, black: number } | null;
  challengedPlayerInfo?: { uid: string, displayName: string } | null;
  playersLeft?: { [uid: string]: boolean };
  lastMove?: { from: Position, to: Position } | null;
  premoves?: { [color in Color]?: { from: Position, to: Position, isForcePower: boolean } | null };
  moveHistory?: Move[];
  chat?: ChatMessage[];
  spectatorChat?: ChatMessage[];
  tournamentId?: string | null;
  tournamentRound?: number | null;
  tournamentPairingId?: string | null;
  showPowerPieces?: boolean;
  showPowerRings?: boolean;
  showOriginalType?: boolean;
  kFen?: string;
  challengeId?: string | null;
  rematchOf?: string | null;
}

export interface LobbyGame {
  gameId: string;
  creatorName: string;
  creatorUid: string;
  creatorRatings: Record<RatingCategory, number>;
  timerSettings: TimerSettings;
  ratingCategory: RatingCategory;
  isRated: boolean;
  showPowerPieces?: boolean;
  showPowerRings?: boolean;
  showOriginalType?: boolean;
}

// Tournament types

export type TournamentStatus = 'lobby' | 'in_progress' | 'finished';
export type PairingMode = 'manual' | 'swiss' | 'arena';
export type PairingResult = '1-0' | '0-1' | '0.5-0.5' | null;
export type PairingStatus = 'pending' | 'starting' | 'playing' | 'finished';

export interface TournamentPlayer {
  playerId: string;          // unique id within the tournament
  uid: string;             // firebase uid (auth required)
  nickname: string;
  score: number;           // cumulative: 1 = win, 0.5 = draw, 0 = loss
  buchholz: number;        // tiebreak: sum of opponents' scores
  sonnebornBerger: number; // tiebreak: sum of beaten opponents' scores + 0.5 * drawn opponents' scores
  joinedAt: number;
  withdrawn?: boolean;
}

export interface TournamentPairing {
  id: string;
  white: string;           // playerId of player
  black: string;           // playerId of player
  gameId: string | null;   // link to /games/{gameId} when started
  result: PairingResult;
  status: PairingStatus;
  createdAt?: number;
  finishedAt?: number;
}

export interface TournamentRound {
  pairings: Record<string, TournamentPairing>;
}

export interface TournamentData {
  id: string;
  name: string;
  hostUid: string;
  hostName: string;
  status: TournamentStatus;
  timerSettings: TimerSettings;
  currentRound: number;
  totalRounds: number;
  pairingMode: PairingMode;
  isPrivate: boolean;
  isRated: boolean;
  createdAt: number;
  players: Record<string, TournamentPlayer>;
  rounds: Record<number, TournamentRound>;
  showPowerPieces?: boolean;
  showPowerRings?: boolean;
  showOriginalType?: boolean;
  kFen?: string;
  flags?: string[];
  expectedStartDate?: string;
  timezone?: string;
  // Arena format settings
  arenaDurationMinutes?: number; // arena ends after this many minutes from startedAt
  arenaMaxGames?: number;        // arena ends when a player finishes this many games
  startedAt?: number;            // timestamp when the tournament was started
  arenaEndsAt?: number;          // timestamp when a timed arena ends
  arenaLock?: { token: string; expiresAt: number }; // prevents concurrent arena pairing cycles
  // uid → playerId lookup; maintained by join/leave; used by DB rules for forfeit validation
  playerUidIndex?: Record<string, string>;
}

declare global {
  const __APP_BUILD_TIME__: string;
  const __RELEASE_TAG__: string;
}
