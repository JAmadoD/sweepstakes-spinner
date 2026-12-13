# Sweepstakes Spinner

A free, browser-based sweepstakes and raffle drawing tool. Load your entrants from a CSV or Excel file, queue up prizes, and spin for weighted, fair winners. Everything runs in your browser: no account, no server, and entrant data never leaves your computer.

![Sweepstakes Spinner with sample entrants and two prizes queued](docs/screenshot.png)

**Try it:** [live demo with sample data](https://jamadod.github.io/sweepstakes-spinner/#sample)

## Highlights

- Import entrants from `.csv` or `.xlsx` (first worksheet).
- Works with a plain `name,phone,email` list or with form exports (such as Jotform) that use `First Name`, `Last Name` and `Full Name 1..10` columns.
- Prize queue: several prizes, several winners per prize, drawn in order.
- Weighted tickets with bonus tickets for referrals (rules below).
- Repeat winners on or off, with immediate effect.
- Fair draws: winners are picked with the browser's cryptographic random number generator.
- Progress is kept if the page is refreshed. **Start over** clears everything.
- Winner history table and a `winners.csv` download that opens cleanly in Excel.

## Usage

1. Download or clone this repo and open `index.html` in a modern browser (Chrome, Edge, Firefox, Safari). Keep the `vendor` folder next to it.
2. Upload a `.csv` or `.xlsx` entrant file, or click **Load sample CSV** to try it.
3. Add prizes with how many winners each one gets.
4. Turn **Allow repeat winners** on or off.
5. Click **Spin** until every prize slot is filled.
6. Click **Download winners CSV** to keep a record.

Opening `index.html#sample` starts with the sample data loaded.

## Ticket rules

Per person (names are matched without regard to upper or lower case):

```text
base_tickets  = +1 per valid entry row
bonus_tickets = +1 per unique extra name listed in Full Name 1..10
                when that person also entered on their own
total_tickets = min(base_tickets + bonus_tickets, 11)
```

- People who appear only as extra names are not entrants unless they also entered.
- Listing yourself does not add a bonus ticket.
- With repeat winners allowed, each win uses up 1 ticket.
- With repeat winners off, past winners are left out of later draws right away.

## Input notes

- Column names are matched loosely, so case, spaces and punctuation differences are fine.
- Recognized columns: name (or first and last name), phone, email, a photo URL (`picture_url`, `photo_url` or `image_url`), and `Full Name 1..10` for referrals. Other columns are ignored.
- Rows without a name are skipped and counted in the import details.
- Photos are only shown when the URL starts with `http://` or `https://`.

## Privacy

Entrant data stays in your browser. The app saves the current session in the browser's local storage so a refresh does not lose a drawing in progress. Click **Start over** when you are done, especially on a shared computer. Sound effects load from Google's public sound library; turn sound effects off to make no outside requests at all.

## Before you run a real sweepstakes

Sweepstakes and raffle rules differ by country and state (for example, many places require a free way to enter). This tool only does the drawing; check the rules that apply to you.

## Third-party code

`vendor/read-excel-file.min.js` is [read-excel-file](https://www.npmjs.com/package/read-excel-file) 9.3.14. It keeps its own MIT License (see `vendor/read-excel-file.LICENSE`).

## License

Free and source available under the AmadoOpenSource License 1.0 (see [LICENSE](LICENSE)). In short: you may use it for anything, including in your business and to make money, and anything you make with it is yours. You may not sell the software itself, charge others to use or host it, or turn it into a paid or closed product. Free changed versions are welcome if they keep this license, publish their full source and credit "Based on Sweepstakes Spinner by Joshua Amado".

Contributions are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md).
