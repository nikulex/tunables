# Project

- TypeScript library of runtime settings.
- Doc comments of the public API stay and are kept up to date.
- `page/index.html` is the page of a tuneboard release: do not edit it, run `npm run fetch-page vX.Y.Z`.
- Check with `npm test`.

# Rules

- Code is self-documenting. Add a comment only when the code really cannot be understood without it: short, why and how, no AI slop. `TODO` and the ones a tool reads are fine. Never delete commented-out code or comments that are already there.
- Keep changes simple; follow the existing code and UI style. No invented help text in UIs, no "·" as a separator, use "|".
- Show the commit message before committing, ask before every push.
- Never read `.env` files.
