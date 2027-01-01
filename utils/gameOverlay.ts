import { GameMode } from '../types';

export type GameOverlayAction = 'restart' | 'backToMenu';

/**
 * Local games restart from the game-over overlay. Every other mode must use the
 * same back navigation as the sidebar button, so online/tournament games and
 * spectated games return to their tournament/lobby instead of resetting to a
 * local game.
 */
export const getGameOverlayAction = (gameMode: GameMode): GameOverlayAction => {
    return gameMode === 'local' ? 'restart' : 'backToMenu';
};
