# Mack's Money

A personal budget dashboard that runs on GitHub Pages. You drop in your USAA statements (PDF) and it reads them, sorts every transaction into a category, and compares each month against your budget.

## Privacy: your financial data never goes into this repo

GitHub Pages sites are **public**, so this site holds only code. Your statements are read **inside your browser**, and the results are saved in that browser's local storage. Nothing gets uploaded to GitHub or anywhere else.

- **Never commit** statements, CSVs or backup `.json` files. The `.gitignore` blocks them for you.
- Keep your backup file somewhere private, like iCloud Drive or Google Drive.
- Data is saved per browser. To use the site on your phone or another computer, open it there and restore your backup file.

## One-time setup

1. On GitHub, create a new repository, for example `finances`.
2. Upload everything in this folder (`index.html`, `css/`, `js/`, `vendor/`, `.nojekyll`, `.gitignore`, `README.md`).
   - Web: **Add file → Upload files**, then drag the folder contents in. Make sure the `css`, `js` and `vendor` folders upload too.
   - Command line: `git add . && git commit -m "Initial site" && git push`
3. Go to **Settings → Pages**. Under **Source**, pick **Deploy from a branch**, then **main** and **/ (root)**, and click **Save**.
4. After about a minute, your site is live at `https://<your-username>.github.io/finances/`.
5. Open the site and go to **Upload & Data → Restore backup**. Choose `macks-money-backup-2026-12-05.json`. That file has your September–November data, account names and budget already set up.

## Monthly routine (about 5 minutes)

1. Download the new statements from USAA: savings ·7927, savings ·0847, checking ·7556 and Visa ·3605.
2. Open **Upload & Data** and drag the PDFs into the drop zone. Each file should show "✓ balances reconcile".
3. On the **Dashboard**, pick the month and read **Things to know this month**.
4. In **Transactions**, fix any wrong categories. The site remembers the merchant, so similar charges get sorted the same way next time.
5. Click **Download backup** and replace your old backup file.

### When is a month "complete"?

Your statements don't line up with calendar months:

| Account | Statement closes around |
|---|---|
| Savings ·7927 / ·0847 | last day of the month |
| Checking ·7556 | the 14th |
| Visa ·3605 | the 7th |

For example, **November** is complete once you've uploaded the Visa statement that closes ~Dec 7 **and** the checking statement that closes ~Dec 14. Until then, the dashboard labels November **partial** and lists what's missing. Uploading the same statement twice is safe, because the site replaces the earlier copy.

Want to close out a month right on the 1st? Download a **CSV** from usaa.com for that exact date range. Choose the account in the CSV dropdown, then drop the file in.

## What's in here

| File | What it does |
|---|---|
| `index.html` | The page |
| `css/style.css` | Styling (light and dark mode) |
| `js/parser.js` | Reads USAA savings, checking and Visa PDFs, plus generic CSVs |
| `js/categorize.js` | Categories and the auto-categorizing rules. Edit `RULES` to add merchants |
| `js/app.js` | Dashboard, budget, trends and storage |
| `vendor/` | pdf.js (Mozilla), which reads PDFs in the browser |
