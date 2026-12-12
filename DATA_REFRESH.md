# Texas Lottery data refresh

The public ComboPiece site does not need a second computer, a local server, or a manually supplied CSV file. GitHub Actions runs the refresh on GitHub's hosted runner and downloads the official Texas Lottery CSVs directly.

## Automatic schedule

The **Refresh Ahead candidates** workflow checks hourly. It performs the full refresh at 11:00, 13:00, 19:00, and 23:00 Central Time. The script checks the `America/Chicago` time zone, so the schedule follows Central daylight/standard time.

## Run a refresh manually

1. Open the repository's [Actions page](https://github.com/kliggins12/kliggins12.github.io/actions/workflows/refresh-ahead.yml).
2. Select **Refresh Ahead candidates**.
3. Select **Run workflow** on the `master` branch.
4. Open the new run and wait for the job to finish successfully.
5. Reload [the ComboPiece site](https://kliggins12.github.io/).

This action runs on GitHub's servers; your AntiX laptop, Windows PC, and phone do not need to be running.

## What is refreshed

The fetch pipeline requests 17 official source CSV files:
- Pick 3, Daily 4, and All or Nothing: morning, day, evening, and night.
- Cash Five, Lotto Texas, Texas Two Step, Mega Millions, and Powerball.

Each valid source CSV is copied byte-for-byte into the matching `.data` file that the website reads. The refresh commits the changed `.data` files to the `master` branch. When new draw dates are detected, the same workflow also rebuilds the existing Ahead analysis and publishes its updated site output.

## Data safeguards

- Each source must contain at least 50 valid parsed drawings.
- A source file that is older than the currently published file is rejected.
- A source file with fewer valid rows than the published file is rejected.
- The workflow stages the `.data` files only after the fetch-and-validation step succeeds.
- If a refresh fails, the prior committed website data remain available. The failed run and its logs appear on the Actions page.

The browser reads the published `.data` snapshots. It does not fetch from the Texas Lottery directly, and no client-side API key or PC-hosted fetch service is required.
