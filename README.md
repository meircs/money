# Money

A phone app for logging expenses into my **Budget Tracking** Google Sheet. It works offline, and you add it to the iPhone home screen as a web app (same setup as the food app).

- **Add**: type the amount on the keypad, tap a category, then Save. "Where?" suggests stores from the sheet and fills in their usual category. You can also change the date, card, currency (CAD, KZT, USD, EUR, GBP, TRY) or add a note.
- **History**: shows what you logged on this phone and whether each entry has reached the sheet. Tap an entry to edit or delete it, and the change goes to the same row in the sheet.
- **Month**: shows spending against your targets by category, income and savings, and pace compared to the day of the month, all read live from the sheet.

Code only, no data. The script URL and key are stored only on the phone.

## How it writes to the sheet

The app sends entries to an Apps Script inside Budget Tracking (`apps-script/Code.gs`), which adds them as rows in **Expenses**:
B date · C vendor · D CAD amount · E category · F note · G account · H currency · I original amount. Column K holds the app's ID for the row. For non-CAD entries, D is `=I×J`, so the FX rate tab converts them.

During the monthly bank-statement update, rows with an ID in column K came from the app. A statement line with the same amount within a few days of one of those rows is that purchase, so it isn't added a second time.

## Setup

1. Open Budget Tracking → **Extensions → Apps Script**. Replace the code with `apps-script/Code.gs` and save.
2. Choose `setup` in the function menu → **Run** → allow access. A pop-up in the sheet shows the **app key**.
3. **Deploy → New deployment** → gear icon → **Web app** → Execute as **Me**, Who has access **Anyone** → Deploy. Copy the **Web app URL**.
4. On the iPhone, open https://meircs.github.io/money/ in Safari → Share → **Add to Home Screen**. Open it, then paste the URL and key into Settings → **Test connection** → Save.

If you change `Code.gs` later: **Deploy → Manage deployments → Edit → Version: New version → Deploy**. The URL stays the same.
If the key ever leaks, run `resetKey` and enter the new key in the app.

## Siri Shortcut (optional)

The same endpoint accepts a simple POST, so a Shortcut can log an expense without opening the app:
`{"key": "...", "amount": 5.40, "category": "Coffee shops", "vendor": "Tim Hortons"}` (account, currency, note and date are optional).

Bump `CACHE` in `sw.js` whenever app files change so phones pick up the update.
