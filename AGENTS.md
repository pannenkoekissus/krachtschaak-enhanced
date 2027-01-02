# Repository instructions

- Run `npm test` after changing game logic or shared utilities.
- Run `npx tsc --noEmit` for type validation.
- Run `npm run build` before finalizing changes that affect the application bundle.
- Vitest tests live alongside source files; game-logic edge cases should be added to `utils/game.test.ts`.
- Add tests for new features, bug fixes and big structural changes
- If a commit does not change behavior, include "(no app)" at the end of the commit message 
- If a commit is large, write an extended description
- database.json is an old sample database
