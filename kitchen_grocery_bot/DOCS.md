# Kitchen grocery bot (Home Assistant app)

The whole bot runs inside Home Assistant. You don't need a separate computer, Docker or YAML for the main features.

- **Kitchen in the sidebar.** This is the kitchen page (the week, tonight's tea, the receipt, cook mode and Settings), opened from Home Assistant's sidebar on your PC or phone.
- **Sensors made for you:** `sensor.grocery_shop`, `sensor.grocery_meals`, `sensor.tea_tonight`, `sensor.grocery_order`, `sensor.grocery_order_changes`, `sensor.grocery_nutrition`, `sensor.grocery_costs` and `sensor.grocery_bot`.
- **Phone notifications** through the Home Assistant app:
  - when the basket's ready
  - when a dinner gets swapped
  - when you need to sign in again
  - when the shop swaps or misses items
  - "what's for tea"
  - the reminders you switch on in Settings

  Tapping a notification opens Kitchen.
- **Your Meals calendar** gets every dinner.
- **On the kitchen Echo:** "time to start tea", defrost reminders, order changes, and Alexa timers from cook mode.
- **Built-in schedule:** the weekly shop (Sunday 1pm by default) and order checks on Sunday evening and delivery day. Home Assistant automations aren't needed.
- **Sign in to Tesco or Sainsbury's** from Kitchen > Settings. You always sign in yourself, by hand.

Your data stays in the app's own storage. It's included in Home Assistant backups and survives updates.

---

## 1. Install

1. **Add the repository.** In Home Assistant, go to **Settings > Apps > App store**. Tap the three dots (top right) > **Repositories**. Paste the repository's GitHub address and tap **Add**, then **Close**.
2. **Find the app.** Refresh the page. **Kitchen grocery bot** appears at the bottom of the store. Open it and tap **Install**.

   The first install takes 10 to 20 minutes, because Home Assistant builds it on your machine and downloads Chrome. Leave the page open until **Start** appears.

It needs a 64-bit Intel or AMD machine (`amd64`), such as a Proxmox VM, a NUC or an old PC. A Raspberry Pi won't work, because Chrome for Linux is Intel/AMD only.

**Is the GitHub repository private?** Home Assistant can only add public repositories. Install it as a **local app** instead:

1. Install the **Samba share** app (Settings > Apps > App store), set a username and password, then start it.
2. On your PC, open the Home Assistant share (Windows: `\\HA-ADDRESS` in File Explorer; Mac: Finder > Cmd+K > `smb://HA-ADDRESS`).
3. Copy the whole `kitchen_grocery_bot` folder from the repository into the **addons** share (newer versions also call it **local_apps**).
4. In **Settings > Apps > App store**, tap the three dots > **Check for updates**. **Kitchen grocery bot** appears under **Local apps**. Install it as above.

To update a local app, copy the new `kitchen_grocery_bot` folder over the old one, check for updates again, then tap **Update** (or **Rebuild**). A local app and the repository app are separate installs, each with its own data. To switch between them, use **Download a backup** in one and **Import** in the other (Kitchen > Settings > Move or back up), then sign in to the shop again.

## 2. Configuration tab

Fill in what you need and tap **Save**:

| Option | What to put |
|---|---|
| **Shop** | `tesco`, or `sainsburys` (beta). |
| **OpenAI key** | Your key from platform.openai.com/api-keys. Using Gemini or OpenRouter instead? Fill in that key and pick it in Kitchen > Settings > AI. |
| **Weekly shop** / **day** / **time** | When the bot plans the week and fills the basket. You still check out yourself. |
| **Check the order** | Leave on. On Sunday at 8pm, and on delivery day (3pm, just before the slot and just after it), the bot looks at the order, so swaps and missing items reach your phone. |
| **Phone to notify** | Your phone's notify action without `notify.`, for example `mobile_app_jamies_iphone`. To find yours, go to **Developer tools > Actions** and type `notify.mobile`. |
| **"What's for tea" time** | For example `16:30`. Tonight's dinner, with its picture, is sent to your phone at that time. |
| **Meals calendar** | For example `calendar.meals`. To make one: **Settings > Devices & services > Add integration > Local calendar**, named `Meals`. |
| **Kitchen Echo** | Your Echo's speak entity from the **Alexa Devices** integration, for example `notify.kitchen_speak`. |
| **Sensors** | Leave on. |
| **Screen sharing password** | Only needed for Tesco: up to 8 characters, used when you sign in (step 4). |

Leave the rest blank unless something below tells you to fill it in.

## 3. Start it

On the **Info** tab:

1. Turn on **Start on boot**, **Watchdog** and **Show in sidebar**.
2. Tap **Start**.
3. Open the **Log** tab. Within a minute you should see `grocery-bot listening on 8787`.
4. **Kitchen** appears in the sidebar.

**Your household** (people, the delivery slot and the budget) lives in `config.json`, in the app's config folder. You don't need to edit it if you're moving from the Docker bot, because the import (step 5) brings yours across.

For a new household:

1. Open the **Studio Code Server** app and go to `/addon_configs/…_kitchen_grocery_bot/config.json`.
2. Change it to suit your household.
3. Restart the app.

Budgets, tea time, allergies, diets and most other things are in Kitchen > Settings instead.

## 4. Sign in to the shop (by hand)

**Tesco:**

1. On the app's **Configuration** tab, open **Network**. Put `5900` next to the screen sharing port, then **Save** and restart the app.
2. In **Kitchen > Settings**, find the shop sign-in and tap **Sign in**.
3. Connect a VNC viewer to the address it shows, for example `vnc://192.168.1.20:5900`. On a Mac, use Finder > Cmd+K. On Windows, use RealVNC Viewer. Use your screen sharing password.
4. Sign in to Tesco in the window that appears, as normal.
5. Back in Kitchen, tap **Done**.
6. Clear the 5900 port again under **Network**, then **Save** and restart the app.

**Sainsbury's (beta):**

1. In **Kitchen > Settings**, tap **Sign in**, then **Open Sainsbury's sign-in**.
2. Sign in on Sainsbury's own page.
3. The page it ends on may look blank. Copy the whole address from the address bar, paste it into Kitchen, then tap **Finish**. Do it straight away: the code in the address only works for about a minute.

The bot never sees or stores your password.

## 5. Moving from the Docker bot

Do these in order, so two bots never fill the basket at once.

1. **Make a backup on the old bot's computer.** Open a terminal, ssh in, and go to the bot's folder (yours may be in a different place):
   ```
   cd ~/docker/grocery-bot
   sudo tar czf ~/kitchen-bot-backup.tgz --exclude='*Cache*' --exclude=tesco-creds.txt data config.json basketeer
   sudo chown $USER ~/kitchen-bot-backup.tgz
   ```
   `sudo` is needed because the bot writes its files as root. If you shop at Sainsbury's, put ` sainsburys` after `basketeer`.
2. **Copy it to your PC or Mac.** In PowerShell or Terminal on the PC (`USER` and `VM-ADDRESS` are your own):
   ```
   scp USER@VM-ADDRESS:~/kitchen-bot-backup.tgz .
   ```
3. **Import it.** In **Kitchen > Settings > Move or back up**, tap **Choose file** and pick `kitchen-bot-backup.tgz`. Wait for **Imported**.
4. **Restart the app** (Info tab), so it reads the imported `config.json`.
5. **Stop the old bot** on its computer:
   ```
   cd ~/docker/grocery-bot && docker compose down
   ```
6. **Remove the old Home Assistant files.** The app now does their jobs, and the old sensors would fight the new ones.
   - `/config/packages/grocery_kitchen.yaml` and `/config/packages/kitchen_interactive.yaml`
   - these automations: Grocery bot result, Grocery bot weekly run, Grocery bot skip button, Tea tonight alert
   - the `grocery_run_weekly` / `grocery_skip` entries in `rest_command:`

   Then go to **Developer tools > YAML > Check configuration**, and **Restart**.
7. **Point the Echo Show at the app:** `http://HA-ADDRESS:8787/kitchen`.
8. **Optional voice extras** ("Alexa, what's for tea", "Alexa, next step"): copy `home-assistant/app/kitchen_voice.yaml` from the repository into `/config/packages/`, and change the two placeholders at its top. The **Kitchen tea and menu** automation (6:30am and 6pm) still works with it.
9. **Optional: essentials by voice** ("Alexa, add bin bags"): on the Kitchen page, **Settings → Voice → Voice add scripts** makes a package for your Essentials buttons. Save it as `/config/packages/kitchen_voice_add.yaml` and restart Home Assistant.

The Tesco sign-in comes across with the import. If the bot says you need to sign in again, do step 4.

If the import stops part-way (a very big file), open the kitchen page directly at `http://HA-ADDRESS:8787/kitchen` and import there.

---

## Notes

- **Skip a week:** open Kitchen and go to the Receipt tab. Scroll to the bottom and tap **Skip this week** twice. That empties the basket.
- **Sensors after a Home Assistant restart:** they come back within 15 minutes.
- **Pictures in sensors and on the Echo Show** use port 8787 on your home network. If they don't show, put the kitchen page's address in **Kitchen page address**, for example `http://192.168.1.20:8787`.
- **Pictures in phone notifications** are copied to the `kitchen-grocery-bot` folder in Home Assistant's Media. Pictures older than three weeks are cleared out.
- **Backups:** Home Assistant backups include the app's data, so they include your shop sign-in. Keep backups encrypted (the default) and don't share them. The bot's own nightly backup (Settings → Move or back up) is switched off in the app, because Home Assistant's backups already cover it.
- **Home network only:** the kitchen page and its actions only answer on your home network (and Tailscale), the same as the Docker bot.
