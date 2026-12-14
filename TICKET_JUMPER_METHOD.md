# Ticket Jumper inside ComboPiece

Ticket Jumper is an additional ComboPiece dashboard view. It reads the existing game data files and does not rewrite them, change the hourly refresh workflow, or replace the Sliding Dial and Number Grid.

## Geometry definitions

### Pick 3
- Use a fixed 10-row by 3-position grid. A draw (abc) is represented by ((0,a),(1,b),(2,c)).
- The position-aware signature is ((b-a,;c-b)). Digit positions are never sorted.
- A draw is a straight line when (2b-a-c=0); otherwise it is classified as a triangle.
- Triangle area is (lvert 2b-a-cvert/2) grid units.
- The secondary congruence signature is the sorted set of the three pairwise squared Euclidean edge lengths.

### Daily 4
- Use a fixed 10-row by 4-position grid, represented by ((0,d_1),(1,d_2),(2,d_3),(3,d_4)).
- The primary signature is the ordered vector of three adjacent digit differences.
- A straight progression has all three differences equal. Other draws are four-position paths.
- The secondary congruence signature is the sorted set of all pairwise squared distances. The four digit positions remain ordered for the primary signature.

### Cash Five, Lotto Texas, Texas Two Step, Powerball, and Mega Millions
- Main-number selections are unordered. Sort the main numbers numerically, then represent them as rank/number coordinates ((0,n_1),(1,n_2),ldots).
- The primary signature is the adjacent-gap vector. This preserves the exact spacing pattern without treating the lottery's displayed draw order as a meaningful position.
- The secondary congruence signature is the sorted set of pairwise squared distances in that rank/number coordinate system.
- Lotto Texas records from 05/07/2003 through 04/22/2006 are parsed as five-main-number drawings, matching ComboPiece's existing historical format.

### All or Nothing
- Treat the 24-number field as the complete universe.
- Build two independent models for every selected session: the sorted 12-number drawn set and its 12-number complement.
- Compare selected-set gaps and complement gaps separately. Do not merge the two sides into one shape history.

## History and cutoff rules

- Pick 3, Daily 4, and All or Nothing remain separated by Morning, Day, Evening, and Night data files.
- The other games use their own game history. No game histories are mixed.
- For a selected draw, the historical ledger only includes draws with a strictly earlier calendar date. Same-date records are excluded because the source data does not establish reliable intraday ordering.
- Exact position-aware matches and congruent matches are reported separately.
- The historical candidate list contains distinct combinations already observed in eligible earlier records. It is not a generated forecast or a promise of future coverage.
- Bonus Ball, Powerball, and Mega Ball are displayed as separate scalar histories and are excluded from main-number geometry.
- Fireball is not used.
- No randomness, heat score, or approximate-shape tolerance is applied. Approximate matching remains unimplemented until a specific tolerance is defined.

## User interface

Open **Ticket Jumper** from ComboPiece's feature tabs. Choose a session where applicable, select a historical draw, or move through the complete history with Previous/Next. The drawing selector is limited to a moving 401-draw window to keep the page responsive on lower-memory devices.

## Ticket Jumper Assumption

- For Pick 3, Daily 4, and All or Nothing, the assumption selector provides five analysis sets: Morning, Day, Evening, Night, and Combined. The four individual modes use only that session's history. Combined loads all four session files, uses the latest available draw as the conditioning shape, and pools matching-shape occurrences across sessions.
- In Combined mode, each prior occurrence is followed within its own session history to that session's next draw on a strictly later calendar date. This avoids treating one session's draw as the next draw in another session. Same-date rows are skipped because intraday order is not established. Other games retain their single-history analysis.
- It counts the following shape signatures and displays every tied most-frequent next shape. It does not choose randomly or use a heat score.
- It lists distinct combinations already present in the eligible earlier history whose exact signature matches each assumed next shape. These are historical matches, not newly generated combinations.
- Pick 3 and Daily 4 retain ordered digit-position differences. Other games use sorted main-number gap signatures. All or Nothing includes both selected-set and complement gaps in its shape identity.
- Pick 3, Daily 4, and All or Nothing remain session-separated. Bonus balls are excluded from main-number shape matching, and Fireball is not used.
- The transition count and denominator are displayed so the assumption's historical support is visible. This is descriptive analysis, not a prediction or guarantee.
