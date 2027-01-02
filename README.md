# Calendar

A zoomable web calendar that shows a whole year and goes down to the hours of one day. The events are kept in a Google Sheet.

Open it: <https://yushakareem.github.io/calendar/>

The first screen has two ways in.

- **Guest** is a demo with invented events. Everything can be tried. Nothing is sent to any sheet, and a reload discards all changes.
- **Yusha Family** is the private family calendar. It needs the shared password, at each opening or reload; a password manager can fill it in. Events are read from and written to the family's Google Sheet.

Contents: [Using it](#using-it) · [On a home screen](#on-a-home-screen) · [How it works](#how-it-works) · [Security](#security) · [Set up from nothing](#set-up-from-nothing) · [Maintenance](#maintenance) · [Development](#development)

## Using it

| To | Do this |
| --- | --- |
| Zoom | Scroll or pinch. Drag to move. |
| Go deeper | In the year, tap or click a month. In the month, tap a day. |
| Go back | Press the button at the top, such as "‹ March 2027" or "‹ 2027", or press Escape. |
| Show or hide categories | Press the eye at the top right and switch categories off or on. **Show all** brings everything back. This changes only this tab, until reload, **Lock** or **Exit**. |
| Change the year | Press ‹ or › beside the year in the year view. |
| Go to the current month | Press **Today**. |
| Add an event | Press **+**. Or, in a day, tap an empty hour, or the top of the day for an all-day event. |
| Edit or delete an event | Go to its day and tap it. |
| Edit categories | In the event form, press **Edit categories**. Each category has a name and a colour. |
| Leave | Press **Exit** (guest) or **Lock** (family). **Lock** also locks the browser's other open tabs. |

Only a title and a start date are required. An event with an end date lasts all day. Deleting a category leaves its events without one. Renaming it renames it on its events.

The family calendar stays unlocked in an open tab until it is reloaded, closed or locked. It reloads every minute while it is visible, so changes by others appear by themselves.

To let a password manager fill in the password, save it when the browser offers to after unlocking. It is filed under the user name **Yusha Family**.

## On a home screen

A shortcut on a phone or tablet has the calendar's icon, is named **Calendar** and opens like an app, without the address bar. It needs the internet, as the page does. Menu names differ a little between versions.

| Device and browser | Add the shortcut |
| --- | --- |
| iPhone or iPad, Safari | Press **Share** (on some iPhones it is in the page menu). Choose **Add to Home Screen**, turn on **Open as Web App** if it is shown, and press **Add**. |
| iPhone or iPad, Chrome | Press **Share** beside the address. Choose **Add to Home Screen**, then **Add**. |
| Android, Chrome | Press **⋮**. Choose **Install and create shortcut** (or **Add to Home screen**), then **Install**. |
| Android, Samsung Internet | Press the install icon in the address bar and choose the Home screen. Without that icon, open the menu and choose **Add page to**, then **Home screen**. |

To replace a shortcut made earlier, touch and hold it and remove it, then add it again. An existing shortcut may otherwise keep its old icon.

A new version of the calendar is loaded when the page is opened afresh. The shortcut has no reload button, so close it from the recent apps and open it again. This also does for any message that says to reload. A new version may take about ten minutes to arrive after it is published.

For a password manager to fill in the password on an iPhone or iPad, autofill must be on for it under **Settings > General > AutoFill & Passwords**; this applies to the shortcut too. If nothing is offered there, copy the password from the password manager and paste it.

## How it works

The site is static files on GitHub Pages. It includes a small encrypted file that holds the address of the sheet script and its key. The password decrypts that file in the browser. The browser then talks directly to the script, which reads and writes the sheet.

```mermaid
flowchart LR
    pages["GitHub Pages<br/>site and encrypted connection file"] -->|download| browser["Browser<br/>password decrypts the file"]
    browser <-->|"HTTPS requests with the key"| script["Sheet script<br/>Apps Script web app"]
    script <--> sheet[("Google Sheet")]
```

The request and reply formats are documented at the top of [apps-script/Code.gs](apps-script/Code.gs).

## Security

**Encrypted:** the sheet script's address and key, in [public/connection.lock.json](public/connection.lock.json) (AES-GCM with a key derived from the password by PBKDF2-SHA-256, 600,000 iterations).

**Not encrypted:** the code, which is public. The events are not part of the site or the repository; they are ordinary data in the owner's Google Sheet.

Limits to understand:

- **Anyone can download the encrypted file and guess at the password offline**, without limit. The password must be long, random and used nowhere else. Let the command generate it. The command refuses short or repetitive passwords, but it cannot tell whether a password is guessable.
- **The script accepts requests from anyone who has the address and the key.** It is deployed with access "Anyone".
- **Everyone with the password has the same full access.** There are no separate accounts. After unlocking, a person can extract the address and key from the browser and use them without the password.
- **Removing one person** therefore needs a new key and a new password. See [Change the key](#change-the-key).
- **Old encrypted files stay in the git history.** Someone who knows an old password can still decrypt the old file. A new password alone does not shut them out. A new key does.
- **The calendar stores no password, key or address in the browser.** The unlocked connection is held in memory only. Versions with **Remember me** stored a key; it is deleted when the calendar is next opened.
- **All sites under `yushakareem.github.io` share the browser's saved passwords and storage**, so the pages published there must be trusted.
- **A password manager makes the device the key.** Anyone who can use an unlocked device with the password saved may be able to open the calendar, and **Lock** does not remove a saved password.
- **A tab that is already unlocked** stays unlocked after a password change. A key change stops it from reading or writing.

Never put the script address, the key, the password or real events in this repository, its issues or its commit messages.

## Set up from nothing

You need a Google account, a GitHub account, [Git](https://git-scm.com/) and [Node.js](https://nodejs.org/) 22.18 or later. Type the commands in Terminal.

### 1. Get the code

```sh
git clone https://github.com/yushakareem/calendar.git
cd calendar
npm ci
```

`npm ci` ends with a count of packages. All later commands are run in this `calendar` folder.

If you use your own copy (a fork or a new repository): in GitHub, open **Settings > Pages** and set **Source** to **GitHub Actions**. If the repository is not named `calendar`, change `base` in [vite.config.ts](vite.config.ts).

### 2. Create the sheet and add the script

1. Create a Google Sheet. Name its first tab `Events`.
2. In row 1, type these headings, one per column:

   `id` `start_date` `end_date` `start_time` `duration` `title` `color`

3. Choose **Extensions > Apps Script**. An editor opens with a file named `Code.gs`.
4. In Terminal, run `pbcopy < apps-script/Code.gs` (macOS) to copy the script. In the editor, select everything in `Code.gs`, paste, and press **Save**.

### 3. Create the key

1. Run `npm run lock-connection`. It says `Created a template:` and names the file `.secrets/connection.json`.
2. Run `npm run lock-connection` again. It asks `There is no key yet. Generate one? [y/n]`. Type `y`.
3. It writes the key into the file and then reports that `"url"` is still wrong. This is expected.
4. Run `nano .secrets/connection.json`. Copy the value of `"key"`, without the quotes. Leave nano with Control+X.
5. In the script editor, open **Project Settings** (gear icon). Under **Script Properties**, add the property `CALENDAR_KEY` with the key as its value. Save.

Git ignores the `.secrets` folder. Keep it that way.

### 4. Deploy the script

1. In the script editor, choose **Deploy > New deployment**. Choose the type **Web app**.
2. Set **Execute as** to **Me** and **Who has access** to **Anyone**. Press **Deploy**.
3. Approve the permission request. Google may warn that the app is not verified; it is your own script.
4. Copy the **Web app** URL. It ends in `/exec`. Keep it private.
5. Run `nano .secrets/connection.json`. Replace the value of `"url"` with this URL, inside the quotes. Save with Control+O and Return, then Control+X.

### 5. Encrypt the connection and publish

1. Run `npm run lock-connection`.
2. At `Password (or press Enter to generate one):` press Return. Save the password that is shown in a password manager.
3. Paste that password at `Password:` and again at `The same password again:`. Nothing appears while you type.
4. You should see `Wrote … public/connection.lock.json and checked that the password unlocks it.`
5. [Publish the file](#publish-the-encrypted-file).
6. Open the site, choose **Yusha Family** and enter the password. The calendar opens with no error message. The script has added a `category` column and a `Categories` tab to the sheet.

### Publish the encrypted file

Commit **only** `public/connection.lock.json`:

```sh
git pull
git add public/connection.lock.json
git commit -m "Update the encrypted connection"
git push
```

On the repository's **Actions** page, the **Publish** run should turn green. The site then uses the new file.

## Maintenance

### Add years

1. Run `git pull`.
2. In [src/core/config.ts](src/core/config.ts), raise `lastYear` in `YEAR_RANGE`, for example from `2028` to `2030`. Nothing else needs to change.
3. Run `npm run check`. All tests should pass.
4. Run:

   ```sh
   git add src/core/config.ts
   git commit -m "Add years"
   git push
   ```

5. When **Publish** is green, reload the site. The › button reaches the new years.

The guest demo has invented events for 2027 and 2028 only. If you raise `firstYear`, events before it stay in the sheet but are no longer shown.

### Change the password

1. Run `git pull`, then `npm run lock-connection`.
2. Choose the new password as in [step 5](#5-encrypt-the-connection-and-publish).
3. [Publish the file](#publish-the-encrypted-file).
4. Give the new password to the others. Each password manager has to be given the new one: save it when the browser offers to, or edit the saved entry.

If the password is forgotten, do the same. The old one is not needed.

If the `.secrets` folder is missing (for example on a new computer), run `npm run lock-connection` once to create the template. Then fill in `"url"` from **Deploy > Manage deployments** and `"key"` from **Script Properties**. Do not generate a new key unless you mean to change it.

### Change the key

Do this when someone must lose access. The family calendar cannot load events between steps 4 and 5.

1. Run `git pull`, then `nano .secrets/connection.json`. Make the key empty (`"key": ""`). Save and leave.
2. Run `npm run lock-connection`. Type `y` to generate a key. Then choose a **new password**.
3. Open the file again with `nano .secrets/connection.json` and copy the new key.
4. In the script editor, under **Project Settings > Script Properties**, replace the value of `CALENDAR_KEY` and save. No new deployment is needed.
5. [Publish the file](#publish-the-encrypted-file).
6. Unlock the site with the new password.

### Update the script

Do this when [apps-script/Code.gs](apps-script/Code.gs) has changed. If a new version of the calendar needs the new script, **update the script first**, then push the calendar.

1. Run `git pull`, then `pbcopy < apps-script/Code.gs`.
2. In the sheet, choose **Extensions > Apps Script**. Replace all of `Code.gs` and press **Save**.
3. Choose **Deploy > Manage deployments**. Press the pencil (edit). Set **Version** to **New version**. Press **Deploy**.
4. Reload the family calendar. It loads without a message about the script.

Do **not** choose **New deployment**. That gives a new address, and the published calendar keeps using the old one.

### Edit categories

1. Open the event form (press **+**), then **Edit categories**.
2. Press **Add category**, or **Edit** beside one.
3. Enter a name, choose a colour and press **Save**. To remove it, press **Delete** and confirm with **Delete category**.
4. Press **Done**.

There can be at most 30 categories, with names of up to 40 characters. Rename them here: renaming in the sheet's `Categories` tab does not update the events.

### Type events into the sheet

Add one row per event in the `Events` tab. Columns may be in any order, and other columns are left alone.

| Column | Accepted | Notes |
| --- | --- | --- |
| `id` | Leave empty | Filled in at the next load. |
| `start_date` | `2027-01-03`, `2027/1/3`, `3 January 2027`, `Jan 3, 2027` | Required. |
| `end_date` | Same as `start_date` | Last day included. Then no time or duration. |
| `start_time` | `14:20`, `9:00`, `2pm`, `2:30 pm` | Empty means all day. |
| `duration` | `1h 30m`, `45m`, `2h`, `1 hr 30 mins` | Needs a start time. At most 168h. |
| `title` | Any text, such as `Test: dentist appointment` | Required. |
| `category` | A category name, such as `Work` or `Home` | Optional. Capitals do not matter. |
| `color` | Leave empty | Not used, but the heading must stay. |

An empty cell or `-` means no value. The calendar shows the row within about a minute.

If you type categories into the `Categories` tab, the colours are: dark green, maroon, purple, brown, blue, red, navy, olive, pink, green, dark orange, teal.

### Messages and what to do

| Message | Meaning and action |
| --- | --- |
| Wrong password. | Retype it. After a password change, use the new one, and update the saved password. |
| Yusha Family is not set up yet. | No encrypted file is published. Follow [Set up](#set-up-from-nothing). |
| Could not load Yusha Family. / Could not load the events. Check the connection and try again. | Check the internet connection and retry. If it persists just after setup, check that **Who has access** is **Anyone** and that the URL is right. Otherwise open **Executions** in the script editor. |
| Could not refresh. Last updated … | The events shown may be old. It retries by itself. |
| The family connection file cannot be used. | Run `npm run lock-connection` and publish the file. |
| Yusha Family needs a secure connection. | Open the page with `https`. |
| The sheet refused the key. | `CALENDAR_KEY` and the published file differ. Lock and unlock. If that fails, check the key in both places, then lock and publish again. |
| The sheet is missing these columns: … | Add those headings to row 1. |
| The sheet script needs updating. | [Update the script](#update-the-script). Until then events can only be viewed. |
| The sheet script did not accept the request. | The calendar and script may differ in version. Update the script and reload. |
| … rows need attention | The list names each row and the fault. Correct the sheet. |
| This event (or category) was changed elsewhere. | Someone else changed it. Save or delete again to override. |
| This event has been deleted elsewhere. | Press **Save** to add it again. |
| … is not in the list of categories | Choose another category, or add that one. |

To recover deleted or changed events, use **File > Version history** in the sheet.

## Development

Use Node.js 22.18 or later. The publishing workflow uses Node 26.

| Command | Does |
| --- | --- |
| `npm ci` | Installs the locked dependencies. |
| `npm run dev` | Serves the calendar at <http://localhost:5173/calendar/>, or the port it prints. |
| `npm run check` | Type checks and runs the tests. |
| `npm run build` | Builds the site into `dist/`. |
| `npm run preview` | Serves the built site. |
| `npm run lock-connection` | Encrypts the connection. |

A local copy uses the same encrypted file, so unlocking it changes the real sheet. Use **Guest** for trials.

The icon is drawn in [icons/app-icon.svg](icons/app-icon.svg), and the browser tab has a simpler one in [public/icon.svg](public/icon.svg). After changing the first, run `node scripts/render-icons.ts`, which makes the PNG files in `public/` with an installed Chrome or Chromium.

Every push to `main` runs [the Publish workflow](.github/workflows/publish.yml): check, build and deploy to GitHub Pages. It needs no secrets.

| Folder | Contents |
| --- | --- |
| `src/core/` | Calendar rules and layout, without browser code. |
| `src/browser/` | Drawing, gestures and forms. |
| `src/lock/` | Encryption and unlocking. |
| `apps-script/` | The sheet script. |
| `scripts/` | The `lock-connection` command and the icon renderer. |
| `icons/` | The master of the icon. |
| `public/` | Files published as they are, including the encrypted connection. |
| `tests/` | Tests. |
