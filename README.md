# CredPal Appraisal Hub

Staff appraisal website for CredPal. The website runs on GitHub Pages and all the data sits in one Google Sheet, connected through Google Apps Script.

What it does:

- **Personal appraisals.** The appraisee (self-appraisal) and the line manager each fill in the CredPal Performance Appraisal Form online: 4 KPIs/OKRs, 6 core competencies, self-appraisal, development plan and sign-off.
- **Monthly department scorecards.** The Departmental Performance Scorecard, with Financial (30%), Customer (25%), Internal Process (25%) and Learning & Growth (20%), scored out of 100.
- **House Cup.** Each department's monthly score counts as its house points. The department's average over the review period then feeds into every member's final score.
- **Word uploads.** Completed .doc/.docx forms go into a Google Drive folder and get logged in the Documents sheet.
- **Live sync.** The page reads the sheet again every 30 seconds. If you change a name, a rating or a setting in the sheet, the website picks it up on the next refresh.
- **Sample data.** 60 staff (CP-0001 to CP-0060) spread across 10 departments, with five months of department scorecards and sample appraisals.

## Signing up and signing in

Staff use their **official email** (only `@credpal.com` by default) and a password they choose.

1. **Sign up.** On the website, click *Sign up* and enter your full name and official email. A 6-digit code goes to that inbox, which proves the address belongs to you. Enter the code and choose a password (at least 8 characters, with a letter and a number).
2. **Wait for approval.** The request lands in the **Accounts** sheet as *Pending*. Until an admin approves it, signing in shows "waiting for approval".
3. **Admin approves**, in either of two places:
   - **Website:** *Sign-ups* tab (admins only). Check the staff record and click **Approve** or **Reject**. The person gets an email when they're approved.
   - **Google Sheet:** in the Accounts sheet, make sure **StaffID** is filled in, then change **Status** to *Approved*.

   If the email matches someone on the Staff sheet, the StaffID is filled in automatically. If it doesn't (for example a new hire), add them to the Staff sheet first, or pick their record on the Sign-ups page.
4. **Forgot password.** Click *Forgot password?*, get a code by email and set a new password. No admin step is needed, because the code proves it's them.

Account statuses: **Pending**, **Approved**, **Rejected** and **Suspended**. Changing someone to *Suspended* or *Rejected* signs them out within 30 seconds.

Settings that control this (Settings sheet):

| Key | What it does |
|---|---|
| `ALLOWED_EMAIL_DOMAIN` | Which email domains can sign up. Separate several with commas, e.g. `credpal.com, credpal.ng` |
| `VERIFY_EMAIL` | `Yes` sends the 6-digit code. Set it to `No` to skip codes; then sign-ups go straight to Pending, and a password reset also needs the admin to approve the account again |
| `ADMIN_NOTIFY_EMAIL` | Optional address that gets an email for every new sign-up |
| `MIN_PASSWORD_LENGTH` | Minimum password length (default 8) |
| `SESSION_HOURS` | How long a sign-in lasts, up to 6 hours |

How passwords are protected:

- Passwords are never stored. The sheet only holds a salted hash, in the hidden PasswordHash and Salt columns.
- Part of the hashing key (the "pepper") is kept in the script's properties, not in the sheet, so a copy of the sheet alone can't be used to guess passwords.
- After 5 wrong passwords, an email is locked out for 15 minutes.
- Password reset gives the same reply whether or not an account exists, so nobody can use it to check which emails are registered.
- Codes expire after 15 minutes, and a code dies after 5 wrong tries.

Emails are sent with the Google account that deployed the script. Free Gmail accounts can send about 100 emails a day; Google Workspace accounts about 1,500.

## Who sees what

Once signed in, the Apps Script checks every request and only sends each person the records they're allowed to see. The server is what keeps data private, not hidden tabs.

| Person | Can see | Can do |
|---|---|---|
| Staff | My Dashboard, My Appraisal, their department's page, House Cup | Fill in their self-appraisal, but only once **AppraisalAccess** is ticked for them |
| Line manager (anyone listed as someone's LineManagerID) | All of the above plus **My Team** | Review each direct report whose AppraisalAccess is ticked |
| ScorecardAccess ticked | Their department page with the scorecard form | Submit the monthly departmental scorecard for their own department |
| Admin (Role = Admin) | Everything, plus the **Sign-ups** page | Approve accounts, and enter or correct any appraisal or scorecard |

Approvals in the **Staff** sheet:

- **AppraisalAccess** (checkbox). Tick it and that person's appraisal unlocks on the site within 30 seconds. Untick it to close it again. The menu also has *Open appraisals for ALL active staff* and *Close appraisals for ALL staff*.
- **ScorecardAccess** (checkbox). Tick it for whoever submits the monthly department scorecard, usually the department lead.
- **Role** (dropdown): Staff, Department Lead or Admin.
- **Status**: anything other than "Active" blocks the person.

In the **Settings** sheet, set `SHOW_RESULTS_TO_STAFF` to `No` to hide manager ratings and final scores from staff until you release results.

**Sample logins** (created only when the sample staff are loaded): the four accounts shown on the demo login page, all using the password `Credpal@2026`. The admin is `tunde.shittu@credpal.com`. Delete these rows from the Accounts sheet, or suspend them, before real staff start using the system.

## Folder layout

```
index.html              the website
css/styles.css          blue theme, Calibri Light + Lato
js/config.js            API URL, logo path, refresh interval  <- edit this
js/definitions.js       form fields, metrics and weights (shared with Apps Script)
js/sample-data.js       60-staff sample generator (shared with Apps Script)
js/access.js            who-can-see-what rules (shared with Apps Script)
js/scoring.js           all score calculations
js/app.js               page logic
assets/                 put credpal-logo.png here
apps-script/Code.gs, Definitions.gs, SampleData.gs, Access.gs   the backend
```

## How the scores work

| Step | Formula | Where to change it |
|---|---|---|
| One appraisal | KPI average × 60% + competency average × 40%, as a % of 5 | `KPI_WEIGHT`, `COMPETENCY_WEIGHT` |
| Personal score | Manager review × 70% + self-appraisal × 30%. If only one exists, it counts in full | `MANAGER_WEIGHT`, `SELF_WEIGHT` |
| Department month | Sum of (rating ÷ 5 × metric weight). Unrated metrics drop out and their weight is shared across the rated ones | metric weights in `definitions.js` |
| House points | Sum of monthly department scores between `PERIOD_START_MONTH` and `PERIOD_END_MONTH` | Settings sheet |
| Final score | Personal × 80% + department period average × 20% | `DEPT_INFLUENCE_WEIGHT` |
| Rating band | 90+ Exceptional, 80 to 89.99 Exceeds, 60 to 79.99 Meets, 50 to 59.99 Below, under 50 Unsatisfactory | `SCORE_BANDS` in `definitions.js` |

The "House effect" column shows how many points the department added or took away from each person.

When there's more than one appraisal for the same person, role and period (or more than one scorecard for a department and month), the last row in the sheet is the one that counts. So the simplest way to correct a score is to edit that row.

## Setup

### 1. Google Sheet and Apps Script

1. Create a new Google Sheet.
2. Go to **Extensions > Apps Script**. Rename the project to **CredPal Appraisal Hub**.
3. Create four script files and paste in the contents from the `apps-script` folder: `Code.gs`, `Definitions.gs`, `SampleData.gs`, `Access.gs`.
4. Save, then reload the Google Sheet. You'll see a **CredPal Appraisal** menu.
5. Click **CredPal Appraisal > Set up / update sheets** and approve the permissions (it needs Sheets and Drive access). This creates the seven tabs, loads the 60 staff (with roles and approval checkboxes), creates the sample logins, renames the file to *CredPal Appraisal Hub - Database* and creates the Drive upload folder.

If you already set up an earlier version, paste in all four files and run **Set up / update sheets** again. It adds the Accounts sheet and any missing columns and settings without touching your data. It doesn't create sample logins on an existing sheet. Instead, sign up on the website yourself, then approve your own account in the Accounts sheet (Status = Approved) and make sure your Staff row has Role = Admin. The old **PIN** column in the Staff sheet is no longer used and can be deleted.

When you run setup for the first time, Google will ask for permission to send email as you. That's for the verification codes and approval emails.

### 2. Publish the backend

1. In Apps Script, go to **Deploy > New deployment > Web app**.
2. Description: `CredPal Appraisal Hub API`. Execute as: **Me**. Who has access: **Anyone**.
3. Copy the URL that ends in `/exec`.

After editing the script later, use **Deploy > Manage deployments > Edit > New version**. That keeps the same URL.

### 3. Website on GitHub Pages

1. Open `js/config.js` and paste the `/exec` URL into `API_URL`.
2. Add the logo as `assets/credpal-logo.png`. If you want a different name, change `LOGO_PATH`. Until a logo is there, the header shows a text "CredPal" wordmark.
3. Push everything to a repo (for example `credpal-appraisal`) and turn on **Settings > Pages > Deploy from branch > main / root**.
4. The site will be at `https://<your-username>.github.io/credpal-appraisal/`.

If `API_URL` is empty, the site runs in demo mode using sample data saved in the browser, with one-click sample logins for each role. In demo mode the verification code is shown on screen instead of being emailed. Demo mode is only for previewing: it does the same checks, but the sample data sits in the browser, so it isn't private.

## Editing data in the sheet

- **Staff:** add, rename or move people between departments. `StaffID` must stay unique.
- **Departments:** add a department here first, then assign staff to it. `HouseColour` sets the colour used in the charts.
- **Settings:** change the review period, the window months and every weight without touching code.
- **Reset:** *CredPal Appraisal > Reset all data to the 60 sample staff* wipes the data tabs and reloads the sample. Settings stay as they are.

## Notes

- Uploaded Word files stay private in the owner's Drive. Only people who have access to that folder can open the links. Share the folder with People Operations if they need to open them.
- The online forms are where scores come from. The Word upload stores the signed document alongside the record, but it doesn't read ratings out of the file.
- The site sends POST requests as plain text, so you don't need any CORS setup.
- `js/definitions.js` / `Definitions.gs`, `js/sample-data.js` / `SampleData.gs` and `js/access.js` / `Access.gs` are copies of each other. If you change one, update its pair.
- Keep the Google Sheet shared only with People Operations and admins. It holds the account list and the approval switches.
