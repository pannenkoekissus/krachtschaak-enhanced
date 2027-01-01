import { describe, expect, it } from 'vitest';
import { GameMode } from '../types';
import { getGameOverlayAction } from './gameOverlay';

describe('getGameOverlayAction', () => {
    it('restarts local games', () => {
        expect(getGameOverlayAction('local')).toBe('restart');
    });

    it.each<GameMode>(['online_playing', 'online_spectating', 'tournament'])(
        'uses shared back navigation for %s',
        (mode) => {
            expect(getGameOverlayAction(mode)).toBe('backToMenu');
        }
    );
});
