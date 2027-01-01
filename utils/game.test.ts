import { describe, expect, it } from 'vitest';
import { BoardState, Color, Piece, PieceType } from '../types';
import {
    applyMoveToBoard,
    createInitialBoard,
    createMoveRecord,
    finalizeTurnState,
    resolveMove,
    createEngineMoveRecord,
    isPromotionMove,
    fenToBoard,
    isKingInCheck,
    relocateDragOriginForPremove,
} from './game';

const piece = (
    type: PieceType,
    color: Color,
    power: PieceType | null = null,
    hasMoved = false
): Piece => ({
    type,
    color,
    power,
    originalType: type,
    isKing: type === PieceType.King,
    hasMoved,
});

const emptyCaptured = () => ({ white: [] as Piece[], black: [] as Piece[] });

describe('resolveMove edge cases', () => {
    it('resolves kingside castling and moves the rook', () => {
        const board = createInitialBoard();
        board[7][4] = piece(PieceType.King, Color.White, null, false);
        board[7][5] = null;
        board[7][6] = null;
        board[7][7] = piece(PieceType.Rook, Color.White, null, false);

        const result = resolveMove(
            board,
            emptyCaptured(),
            null,
            Color.White,
            { row: 7, col: 4 },
            { row: 7, col: 6 }
        );

        expect(result.kind).toBe('move');
        if (result.kind !== 'move') return;
        expect(result.board[7][6]?.type).toBe(PieceType.King);
        expect(result.board[7][5]?.type).toBe(PieceType.Rook);
        expect(result.board[7][7]).toBeNull();
    });

    it('does not treat a King power move as castling', () => {
        const board = createInitialBoard();
        board[7][4] = piece(PieceType.King, Color.White, PieceType.Rook, false);
        board[7][5] = null;
        board[7][6] = null;
        board[7][7] = piece(PieceType.Rook, Color.White, null, false);

        const result = resolveMove(
            board,
            emptyCaptured(),
            null,
            Color.White,
            { row: 7, col: 4 },
            { row: 7, col: 6 },
            { isForcePower: true }
        );

        expect(result.kind).toBe('move');
        if (result.kind !== 'move') return;
        expect(result.wasForcedPowerMove).toBe(true);
        expect(result.board[7][5]).toBeNull();
    });

    it('creates a promotion result with reconstructed promotion data', () => {
        const board: BoardState = Array.from({ length: 8 }, () => Array(8).fill(null));
        board[1][0] = piece(PieceType.Pawn, Color.White);

        const result = resolveMove(
            board,
            emptyCaptured(),
            null,
            Color.White,
            { row: 1, col: 0 },
            { row: 0, col: 0 }
        );

        expect(result.kind).toBe('promotion');
        if (result.kind !== 'promotion') return;
        expect(result.promotionData.from).toEqual({ row: 1, col: 0 });
        expect(result.promotionData.position).toEqual({ row: 0, col: 0 });
    });

    it('resolves an ambiguous pawn en passant without force power', () => {
        const board: BoardState = Array.from({ length: 8 }, () => Array(8).fill(null));
        board[4][4] = { ...piece(PieceType.Pawn, Color.White, PieceType.Pawn), originalType: PieceType.Queen };
        board[3][5] = piece(PieceType.Pawn, Color.Black);

        const result = resolveMove(
            board,
            emptyCaptured(),
            { row: 5, col: 5 },
            Color.White,
            { row: 4, col: 4 },
            { row: 5, col: 5 },
            { enPassantChoice: 'move' }
        );

        expect(result.kind).toBe('move');
        if (result.kind !== 'move') return;
        expect(result.capturedPiece).toBeNull();
        expect(result.board[5][5]?.type).toBe(PieceType.Pawn);
        expect(result.board[3][5]?.type).toBe(PieceType.Pawn);
    });

    it('returns invalid for out-of-bounds and wrong-turn moves', () => {
        const board = createInitialBoard();

        expect(resolveMove(board, emptyCaptured(), null, Color.White, { row: -1, col: 0 }, { row: 0, col: 0 }).kind)
            .toBe('invalid');
        expect(resolveMove(board, emptyCaptured(), null, Color.White, { row: 0, col: 0 }, { row: 1, col: 0 }).kind)
            .toBe('invalid');
    });
});

describe('move records and replay', () => {
    it('records and replays kingside castling explicitly', () => {
        const before = createInitialBoard();
        const after = createInitialBoard();

        before[7][5] = null;
        before[7][6] = null;
        after[7][5] = null;
        after[7][6] = null;

        after[7][4] = null;
        after[7][6] = { ...before[7][4]!, hasMoved: true };
        after[7][7] = null;
        after[7][5] = { ...before[7][7]!, hasMoved: true };

        const king = before[7][4]!;
        const record = createMoveRecord(
            before,
            after,
            { row: 7, col: 4 },
            { row: 7, col: 6 },
            king,
            null,
            null
        );

        expect(record.isCastle).toBe(true);
        expect(record.notation).toBe('O-O');

        const replayed = applyMoveToBoard(before, record);
        expect(replayed[7][6]?.type).toBe(PieceType.King);
        expect(replayed[7][5]?.type).toBe(PieceType.Rook);
    });

    it('does not infer castling for a King power move record', () => {
        const before = createInitialBoard();
        before[7][4] = piece(PieceType.King, Color.White, PieceType.Rook, false);

        const after = before.map(row => [...row]);
        after[7][4] = null;
        after[7][6] = piece(PieceType.King, Color.White, PieceType.Rook, true);

        const record = createMoveRecord(
            before,
            after,
            { row: 7, col: 4 },
            { row: 7, col: 6 },
            before[7][4]!,
            null,
            null,
            false
        );

        expect(record.isCastle).toBe(false);
        expect(record.notation).not.toBe('O-O');
    });

    it('records en passant captures on an empty target square', () => {
        const before: BoardState = Array.from({ length: 8 }, () => Array(8).fill(null));
        before[3][4] = piece(PieceType.Pawn, Color.White);
        before[3][5] = piece(PieceType.Pawn, Color.Black);

        const after = before.map(row => [...row]);
        after[3][5] = null;
        after[2][5] = piece(PieceType.Pawn, Color.White, null, true);
        after[3][4] = null;

        const record = createMoveRecord(
            before,
            after,
            { row: 3, col: 4 },
            { row: 2, col: 5 },
            before[3][4]!,
            before[3][5]!,
            null
        );

        expect(record.isEnPassant).toBe(true);
    });
});

describe('engine make-unmake regression', () => {
    it('restores the board and en passant state after a non-en-passant diagonal pawn move', async () => {
        const { MutableBoard } = await import('../engine');
        const board: BoardState = Array.from({ length: 8 }, () => Array(8).fill(null));
        board[5][5] = piece(PieceType.Pawn, Color.White, PieceType.Pawn);
        board[5][2] = piece(PieceType.Queen, Color.Black);

        const mutableBoard = new MutableBoard(board, Color.White, null);
        const move = createEngineMoveRecord({
            board,
            from: { row: 5, col: 5 },
            to: { row: 2, col: 2 },
            movingPiece: board[5][5]!,
            enPassantTarget: null,
        });

        const undo = mutableBoard.makeMove(move);
        mutableBoard.unmakeMove(undo);

        expect(mutableBoard.board[5][5]?.type).toBe(PieceType.Pawn);
        expect(mutableBoard.board[5][2]?.type).toBe(PieceType.Queen);
        expect(mutableBoard.board[2][2]).toBeNull();
        expect(mutableBoard.enPassantTarget).toBeNull();
    });
});

describe('engine promotion and en-passant regression', () => {
    it('restores a promoted pawn and the original board after make/unmake', async () => {
        const { MutableBoard } = await import('../engine');
        const board: BoardState = Array.from({ length: 8 }, () => Array(8).fill(null));
        board[1][0] = piece(PieceType.Pawn, Color.White);

        const mutableBoard = new MutableBoard(board, Color.White, null);
        const move = createEngineMoveRecord({
            board,
            from: { row: 1, col: 0 },
            to: { row: 0, col: 0 },
            movingPiece: board[1][0]!,
            enPassantTarget: null,
            promotion: PieceType.Queen,
        });

        const undo = mutableBoard.makeMove(move);
        expect(mutableBoard.board[0][0]?.type).toBe(PieceType.Queen);
        mutableBoard.unmakeMove(undo);

        expect(mutableBoard.board[1][0]?.type).toBe(PieceType.Pawn);
        expect(mutableBoard.board[0][0]).toBeNull();
    });

    it('removes and restores only the explicitly marked en-passant pawn', async () => {
        const { MutableBoard } = await import('../engine');
        const board: BoardState = Array.from({ length: 8 }, () => Array(8).fill(null));
        board[3][4] = piece(PieceType.Pawn, Color.White);
        board[3][5] = piece(PieceType.Pawn, Color.Black);

        const mutableBoard = new MutableBoard(board, Color.White, { row: 2, col: 5 });
        const move = createEngineMoveRecord({
            board,
            from: { row: 3, col: 4 },
            to: { row: 2, col: 5 },
            movingPiece: board[3][4]!,
            enPassantTarget: { row: 2, col: 5 },
        });

        expect(move.isEnPassant).toBe(true);
        const undo = mutableBoard.makeMove(move);
        expect(mutableBoard.board[3][5]).toBeNull();
        mutableBoard.unmakeMove(undo);
        expect(mutableBoard.board[3][5]?.type).toBe(PieceType.Pawn);
    });
});

describe('engine king-capture regression', () => {
    it('generates and prioritizes a move that captures the opponent king', async () => {
        const { MutableBoard, default: KrachtschaakAI } = await import('../engine');
        const board: BoardState = Array.from({ length: 8 }, () => Array(8).fill(null));
        board[7][4] = piece(PieceType.King, Color.White);
        board[6][4] = piece(PieceType.Rook, Color.White);
        board[0][4] = piece(PieceType.King, Color.Black);

        const mutableBoard = new MutableBoard(board, Color.White, null);
        const moves = KrachtschaakAI.generateLegalMoves(mutableBoard);
        const kingCapture = moves.find(move => move.captured === PieceType.King);

        expect(kingCapture).toBeDefined();
        expect(kingCapture?.to).toEqual({ row: 0, col: 4 });

        const undo = mutableBoard.makeMove(kingCapture!);
        expect(mutableBoard.board[0][4]?.color).toBe(Color.White);
        mutableBoard.unmakeMove(undo);
    });
});

describe('engine king-safety regression', () => {
    it('does not remove a non-en-passant piece for the diagonal pawn power move', async () => {
        const { MutableBoard } = await import('../engine');
        const fen = '5rk1/pP[p,p,0]p1nppp/8/4pn[n,p,0]2/1P6/2q[q,n,0]1BP[p,b,0]2/5P1P/R2QKB1R w KQ - 2 19';
        const parsed = fenToBoard(fen);
        expect(parsed).not.toBeNull();
        if (!parsed) return;

        const move = {
            from: { row: 5, col: 5 },
            to: { row: 2, col: 2 },
            piece: PieceType.Pawn,
            color: Color.White,
            isForcePower: true,
            afterPower: null,
            notation: 'f3-c6^',
        };

        const mutableBoard = new MutableBoard(parsed.board, Color.White, null);
        const undo = mutableBoard.makeMove(move);

        expect(mutableBoard.board[5][2]?.type).toBe(PieceType.Queen);
        expect(mutableBoard.board[5][2]?.color).toBe(Color.Black);
        expect(isKingInCheck(mutableBoard.board, Color.White)).toBe(true);

        mutableBoard.unmakeMove(undo);
    });
});

describe('engine move records', () => {
    it('builds engine metadata for a normal capture', () => {
        const board: BoardState = Array.from({ length: 8 }, () => Array(8).fill(null));
        board[4][4] = piece(PieceType.Knight, Color.White);
        board[2][3] = piece(PieceType.Rook, Color.Black);

        const record = createEngineMoveRecord({
            board,
            from: { row: 4, col: 4 },
            to: { row: 2, col: 3 },
            movingPiece: board[4][4]!,
            enPassantTarget: null,
        });

        expect(record.captured).toBe(PieceType.Rook);
        expect(record.afterPower).toBe(PieceType.Rook);
        expect(record.notation).toBe('Ne4xd6');
    });

    it('recognizes pawn promotion and capture-on-promotion-rank cases', () => {
        const board: BoardState = Array.from({ length: 8 }, () => Array(8).fill(null));
        const pawn = piece(PieceType.Pawn, Color.White);
        board[1][0] = pawn;

        expect(isPromotionMove(board, { row: 1, col: 0 }, { row: 0, col: 0 }, pawn, null, Color.White)).toBe(true);

        const rook = piece(PieceType.Rook, Color.White);
        board[1][0] = null;
        board[1][0] = rook;
        board[0][1] = piece(PieceType.Pawn, Color.Black);
        expect(isPromotionMove(board, { row: 1, col: 0 }, { row: 0, col: 1 }, rook, null, Color.White)).toBe(true);
    });
});

describe('turn finalization', () => {
    it('reset halfmove clock and appends exactly one move record', () => {
        const board = createInitialBoard();
        const pawn = board[6][0]!;

        const result = finalizeTurnState({
            board,
            boardBefore: board,
            turn: Color.White,
            halfmoveClock: 20,
            positionHistory: {},
            resetHalfmoveClock: true,
            capturedPieces: emptyCaptured(),
            enPassantTarget: null,
            moveHistory: [],
            move: { from: { row: 6, col: 0 }, to: { row: 5, col: 0 } },
            movingPiece: pawn,
        });

        expect(result.halfmoveClock).toBe(0);
        expect(result.moveHistory).toHaveLength(1);
        expect(result.moveRecord?.from).toEqual({ row: 6, col: 0 });
    });

    it('increments repetition count for a reversible move', () => {
        const board = createInitialBoard();
        const knight = board[7][1]!;

        const result = finalizeTurnState({
            board,
            boardBefore: board,
            turn: Color.White,
            halfmoveClock: 1,
            positionHistory: {},
            resetHalfmoveClock: false,
            capturedPieces: emptyCaptured(),
            enPassantTarget: null,
            moveHistory: [],
            move: { from: { row: 7, col: 1 }, to: { row: 5, col: 2 } },
            movingPiece: knight,
        });

        expect(Object.values(result.positionHistory)).toContain(1);
    });

    it('sets fifty-move draw status at 100 halfmoves', () => {
        const board = createInitialBoard();

        const result = finalizeTurnState({
            board,
            boardBefore: board,
            turn: Color.White,
            halfmoveClock: 99,
            positionHistory: {},
            resetHalfmoveClock: false,
            capturedPieces: emptyCaptured(),
            enPassantTarget: null,
            move: null,
        });

        expect(result.status).toBe('draw_fiftyMove');
        expect(result.halfmoveClock).toBe(100);
    });
});

describe('relocateDragOriginForPremove', () => {
    const premove = { from: { row: 6, col: 4 }, to: { row: 4, col: 4 } };

    it('moves the drag origin when the dragged piece is the premoved piece', () => {
        expect(relocateDragOriginForPremove({ row: 6, col: 4 }, premove)).toEqual({ row: 4, col: 4 });
    });

    it('keeps the drag origin when a different piece was premoved', () => {
        expect(relocateDragOriginForPremove({ row: 7, col: 6 }, premove)).toEqual({ row: 7, col: 6 });
    });

    it('returns the origin unchanged when there is no drag or premove', () => {
        expect(relocateDragOriginForPremove(null, premove)).toBeNull();
        expect(relocateDragOriginForPremove({ row: 6, col: 4 }, null)).toEqual({ row: 6, col: 4 });
    });
});
