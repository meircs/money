# Money

A phone app for **viewing** my money. It reads live from my **Budget Tracking** and **Net Worth Tracker** Google Sheets, and you add it to the iPhone home screen as a web app (same setup as the food app). Claude stays the main way expenses get logged. The app is for looking at the numbers.

- **Home**: net worth (hidden until you tap Show) with its change since last month-end, this month's spending against target, income and savings, accounts that need updating, and the latest expenses.
- **Month**: spending against targets by category, pace for the day of the month, and the latest expenses in the sheet.
- **Wealth** (read-only): net worth trend, how it splits between cash, investments and property, liquid net worth, registered accounts, after-tax value, the total in tenge and US dollars, accounts grouped by bank (tap one to see its holdings, and anything not updated in 60+ days is flagged), TFSA/RRSP/FHSA room, and totals by country and currency. Amounts stay hidden until you tap the eye.
- **+**: a quick way to add an expense (like cash) when messaging Claude isn't convenient. It works offline and syncs later, and History lets you edit or delete what you added on the phone.
- **Face ID lock** (Settings): asks for Face ID when you open the app, or when you come back to it after more than a minute. It uses a passkey stored on the phone.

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
