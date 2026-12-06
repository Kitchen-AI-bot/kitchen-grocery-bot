# Setup guide

> **Got Home Assistant OS?** The bot can run as a Home Assistant app instead, with no Docker or separate computer. It's quicker to set up: follow [the app's guide](../kitchen_grocery_bot/DOCS.md) instead of this one.

This takes you from nothing to your first Tesco basket filled by the bot using Docker. It's written for beginners: every step tells you what to type and what you should see. If you know Docker, skim the commands.

Allow about an hour the first time. Most of it is waiting for downloads.

**Contents**

1. [What you need](#1-what-you-need)
2. [Install Docker](#2-install-docker)
3. [Get the code](#3-get-the-code)
4. [Your settings: .env and config.json](#4-your-settings)
5. [Start the bot](#5-start-the-bot)
6. [Sign the bot in to Tesco (by hand)](#6-sign-the-bot-in-to-tesco-by-hand)
7. [Your first shop](#7-your-first-shop)
8. [Make it run every week](#8-make-it-run-every-week)
9. [The kitchen page and the phone app](#9-the-kitchen-page-and-the-phone-app)
10. [Settings inside the app](#10-settings-inside-the-app)
11. [Updating, stopping and removing](#11-updating-stopping-and-removing)
12. [Troubleshooting](#12-troubleshooting)

Throughout this guide, `ADDRESS` means your bot computer's address on your home network, for example `192.168.1.50`. Step 5 shows how to find it.

---

## 1. What you need

- **A computer that stays switched on** (the "bot computer"):
  - **Good choices:** a mini PC, an old laptop, a NAS that runs Docker, or a virtual machine on Proxmox, Hyper-V and so on.
  - **Processor:** 64-bit Intel or AMD (x86-64). **Raspberry Pi and other ARM computers aren't supported yet**, because the Tesco part uses Google Chrome, which isn't made for them.
  - **Operating system:** Linux. Debian 12/13 or Ubuntu 22.04/24.04 are what this guide uses.
  - **Size:** 4 GB of memory and 10 GB of free disk space.
  - Docker Desktop on Windows or Mac may work, but hasn't been tested.
- **A Tesco account** with home delivery to your address.
- **An AI account and key.** OpenAI is the default: make a key at [platform.openai.com/api-keys](https://platform.openai.com/api-keys) and add a few pounds of credit. A normal week costs pennies. Set a monthly limit under Billing so there are no surprises. Other AIs can be chosen later in Settings (beta).
- **A GitHub account** (free) is only needed if you want to report problems or ideas. You don't need one to download the bot.
- **A way to type commands on the bot computer:** its own keyboard and screen, or SSH from your PC (`ssh you@ADDRESS` in Windows Terminal, Mac Terminal or PuTTY).

---

## 2. Install Docker

On the bot computer:

```
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
```

Log out and back in (or reboot) so the second line takes effect.

**Check:**

```
docker run --rm hello-world
```

You should see `Hello from Docker!`. If it says "permission denied", you haven't logged out and back in yet.

> **On a NAS** (Synology, QNAP, UGREEN, TrueNAS): install the NAS's own Docker or Container app, turn on SSH in its settings, then do the rest of this guide over SSH.

---

## 3. Get the code

On the bot computer:

```
sudo apt update && sudo apt install -y git
git clone https://github.com/Kitchen-AI-bot/kitchen-grocery-bot.git ~/kitchen-grocery-bot
cd ~/kitchen-grocery-bot
```

> **Asked for a username and password?** The repository is still private, so only invited testers can download it. Accept the invite in your email, then sign in once with the GitHub tool: install it from [cli.github.com](https://cli.github.com), run `gh auth login`, and choose GitHub.com → HTTPS → Yes → Login with a web browser. Then run the `git clone` line again.

**Check:** `ls` shows files like `docker-compose.yml`, `server.mjs` and `README.md`.

---

## 4. Your settings

There are two files, and both stay on your computer. They're listed in `.gitignore`, so they can never be uploaded by mistake.

### 4a. Secrets: `.env`

```
cp .env.example .env
nano .env
```

Fill in two things:

- `OPENAI_API_KEY=` your OpenAI key, which starts with `sk-`.
- `RUN_TOKEN=` a long random password. Make one in a second terminal with `openssl rand -hex 24` and paste it in. Write it down; you'll need it in step 7.

Leave `HA_WEBHOOK_URL` empty unless you're setting up Home Assistant (see [HOME-ASSISTANT.md](HOME-ASSISTANT.md)).

Save with **Ctrl+O**, then **Enter**, then exit with **Ctrl+X**.

### 4b. Your household: `config.json`

```
cp config.example.json config.json
nano config.json
```

The important parts:

| Setting | What it means |
|---|---|
| `shop` | `"tesco"` (the usual) or `"sainsburys"` (beta, see step 6) |
| `headcount` | Who eats dinner at home each day: `adults`, `kids`, `toddlers` (toddlers get half portions) |
| `weekly_budget_gbp` | Total for food plus snacks and drinks, in pounds |
| `extras_allowance_gbp` | How much of that is for snacks and drinks |
| `delivery` | Your usual delivery day and slot, e.g. `"weekday": "Mon", "start": "18:00", "end": "19:00"` |
| `quick_meal_days` | Days that need a quick dinner (30 minutes or less), e.g. delivery day |
| `dislikes` | Foods never to use, e.g. `["mushrooms", "olives"]`. Single words also keep them out of the Clubcard or Nectar deals (add `"pork"`, `"bacon"` and so on if you don't eat pork) |
| `dietary_notes` | Anything the AI must follow, in plain English |
| `family_notes` | Who you are and your favourite dinners, in plain English |
| `pinned_staples` | Things bought every week (milk, bananas…). Each needs the Tesco product number: open the product on tesco.com, and it's the number at the end of the page address. At Sainsbury's, leave it as it is: the bot finds each one by name (or add `"sainsburys_sku"` for an exact product) |
| `extras` | The snacks and drinks it picks from each week |
| `home_location` | Roughly where you live (latitude, longitude), only used for the app's Auto dark mode |

> `dislikes`, `dietary_notes` and `family_notes` are sent to the AI as written, so leave out names and health details (see [Safety and privacy](SAFETY.md)).

The file must stay valid JSON: keep the quotes, commas and brackets as they are. Check it with:

```
python3 -m json.tool config.json > /dev/null && echo OK
```

Most of these can be changed later in the app's Settings. **Settings → Household** covers who eats each night, the delivery slot, quick nights, the weekly staples and "never use" foods, so after the first start you needn't edit config.json for those. What you set on the page takes over from config.json.

---

## 5. Start the bot

```
mkdir -p data basketeer sainsburys
docker compose up -d --build
```

The first build takes 5 to 15 minutes, because it downloads Google Chrome for the Tesco part. Later starts take seconds.

**Check:**

```
docker logs --tail 5 grocery-bot
```

The last line should say `grocery-bot listening on 8787`.

Find the bot computer's address:

```
hostname -I
```

The first number, e.g. `192.168.1.50`, is your `ADDRESS`. Open **http://ADDRESS:8787/kitchen** in a browser on your phone or PC. You'll see the kitchen page, empty until the first shop.

> It's worth giving the bot computer a fixed address. In your router's settings this is usually called a "DHCP reservation", so the address never changes.

---

## 6. Sign the bot in to Tesco (by hand)

The bot uses its own Chrome window to fill your basket. You sign that window in yourself, once, by viewing its screen. The bot never sees or stores your password. The sign-in usually lasts a good while before Tesco asks again.

1. **First time only:** set a password for viewing the bot's screen (maximum 8 characters):
   ```
   docker exec -it grocery-bot sh /app/tesco-signin.sh password
   ```
2. **Start the sign-in:**
   ```
   docker exec -it grocery-bot sh /app/tesco-signin.sh login
   ```
   It says screen sharing is on.
3. **Connect to the bot's screen** from your PC or Mac:
   - **Mac:** in Finder press **Cmd+K**, type `vnc://ADDRESS` and click Connect.
   - **Windows:** install the free [RealVNC Viewer](https://www.realvnc.com/en/connect/download/viewer/) and connect to `ADDRESS`.

   Enter the password from step 1.
4. **In the Chrome window that appears,** sign in to Tesco as normal (email, password, and any code Tesco sends you).
5. **Back in the terminal, press Enter.** Screen sharing switches itself off.

**When to do this again:** if the bot (or Home Assistant) says the Tesco sign-in has expired, repeat steps 2 to 5. The app can also check this for you every Saturday (Settings → Tesco sign-in).

### Or shop at Sainsbury's instead (beta)

The bot can fill a Sainsbury's basket instead of a Tesco one. It uses [pysainsburys](https://github.com/pantherale0/pysainsburys), an unofficial tool. The same rules apply: it never checks out or pays, and you sign in by hand. Prices use Nectar Prices, so link your Nectar card to your Sainsbury's account. You don't need the Tesco steps above or screen sharing.

1. **Choose Sainsbury's.** In `config.json`, add this line straight after the first `{`:
   ```
   "shop": "sainsburys",
   ```
   Check the file with `python3 -m json.tool config.json > /dev/null && echo OK`, then restart the bot: `docker compose up -d`
2. **Start the sign-in:**
   ```
   docker exec -it grocery-bot sh /app/sainsburys-signin.sh
   ```
   It shows a long link.
3. **Open the link** in the browser on your PC or Mac (copy all of it), and sign in on Sainsbury's own page as normal.
4. **Copy the address straight away.** The page it ends on may look blank or show an error. That's fine. Copy the whole address from the address bar: it starts with `https://www.sainsburys.co.uk/gol-ui/oauth/redirect?code=`.
5. **Paste it into the terminal** and press Enter. It says `Signed in to Sainsbury's`. The code in that address only works once and only for a minute or so, so if it says it wasn't accepted, start again from step 2.

**Check:** Settings → Sainsbury's sign-in → **Check now** should say "Signed in to Sainsbury's".

Good to know:

- **Staples:** Tesco product numbers don't work at Sainsbury's, so the bot finds your staples by name. To pin an exact product, add `"sainsburys_sku"` to it. The number is in the product picture's address: right-click the picture on sainsburys.co.uk, copy the image address, and it's the number after `/gol/`.
- **Essentials buttons** chosen at Tesco need choosing again. The app shows "Choose its Sainsbury's product" on each one.
- **Not ready yet:** reading substitutions and missing items from a Sainsbury's order (it shows the order number and total), and Home Assistant's messages still say Tesco.
- **Going back to Tesco:** set `"shop": "tesco"` and restart.

---

## 7. Your first shop

This fills your real Tesco basket for the coming week (it doesn't check out). Replace `YOUR_RUN_TOKEN` with the token from step 4a:

```
curl -s -X POST -H "X-Token: YOUR_RUN_TOKEN" http://localhost:8787/run-weekly
```

You should see `{"started":true}`. Watch it work:

```
docker logs -f grocery-bot
```

Press **Ctrl+C** to stop watching; the bot carries on. A run takes a few minutes: planning, real Tesco prices, re-planning if it's over budget, filling the basket, then recipes and product photos.

**Check:**

- The **Tesco app or website** shows the basket.
- **http://ADDRESS:8787/kitchen** shows the week's dinners, the receipt and the recipes.

Check out on Tesco when you're happy. You can swap any dinner first from the kitchen page.

---

## 8. Make it run every week

Pick one of these.

**A. With Home Assistant:** see [HOME-ASSISTANT.md](HOME-ASSISTANT.md). You also get phone notifications, a Skip button, the Meals calendar and the Echo.

**B. Without Home Assistant:** use the bot computer's own scheduler (cron).

First make sure the computer's clock is on UK time:

```
sudo timedatectl set-timezone Europe/London
```

Then open the schedule:

```
crontab -e
```

(If it asks which editor to use, choose nano.) Add these two lines at the bottom, replacing `YOUR_RUN_TOKEN` both times:

```
0 13 * * 0     curl -s -X POST -H "X-Token: YOUR_RUN_TOKEN" http://localhost:8787/run-weekly >/dev/null
0 15,20 * * *  curl -s -X POST -H "X-Token: YOUR_RUN_TOKEN" http://localhost:8787/api/order/refresh >/dev/null
```

- **The first line** plans the week and fills the basket every Sunday at 1pm.
- **The second line** checks your Tesco order twice a day, at 3pm and 8pm. That's how it notices when you've checked out, and spots substitutions and missing items.

Save and exit. Without Home Assistant there's no "basket ready" message, so look at the kitchen page on Sunday afternoon.

---

## 9. The kitchen page and the phone app

- **Tablet or Echo Show:** open **http://ADDRESS:8787/kitchen** and leave it there. On an Echo Show, use the Silk browser.
- **Phone:** open **http://ADDRESS:8787/kitchen?app=1**:
  - **iPhone:** in Safari, tap **Share → Add to Home Screen**.
  - **Android:** in Chrome, tap the **⋮ menu → Add to Home screen**.

  It opens like an app, with Home, Week, Receipt, Essentials and More. The first time, a short welcome tour walks you through it.

It only works on your home Wi-Fi. Notifications from the phone app itself need a secure (https) address, for example through Tailscale. That's an advanced extra and isn't covered in this test release. Home Assistant notifications work without it.

---

## 10. Settings inside the app

Open **More → Settings** on the phone, or the **Settings** tab on the kitchen page:

- **Household:** who eats each night (adults, children and toddlers, day by day), with quick choices **Just me**, **Couple** and **Family of 4**. Also the delivery slot, quick nights, the weekly staples (each with a rough price), "never use" foods, the children's first names and kids' night. **Just me** plans for one person: small packs, dishes that scale down, and packs shared across the week.
- **Cooking:** tea time (the start-cooking reminder works back from it), **Cook with** (oven, air fryer, or both: recipes and plans follow it), **Cook once, eat twice** (one double batch a week, eaten again as another night's tea or the next day's lunch), defrost reminder, Alexa timers.
- **Budget:** food, snacks & drinks, and a **monthly budget** for the monthly spending report in History (leave it blank to work it out from the weekly budgets).
- **Breakfast and lunch:** off unless you switch them on. Each has its own budget on top of dinners.
  - Breakfast: quick weekday breakfasts, and weekend fry-ups on Saturday, Sunday or both.
  - Lunch: 15-minute lunches, healthy lunches, or both, on every day, weekdays or weekends.
  - **Update this week** adds them to this week's basket now. Otherwise they start with the next shop.
- **Freezer:** freezer ideas on or off. When it's on, photograph the freezer from Cupboard → **Freezer**, and the Cupboard tab suggests dinners that use it up.
- **Shopping checks:** brands, the **price check** against the other shop (it only tells you), **use-by nudges**, the waste check, drinks a week, and the price watch.
- **Regular nights:** nights nobody cooks every week (takeaway or out).
- **Tesco (or Sainsbury's) sign-in:** a Saturday check, or **Check now**. It also shows which shop is set.
- **AI (beta):** the **In use now** card shows which AI and model the bot is using, and which one did each job last. Below it, choose the AI company and model. Add the matching key to `.env` first, restart the bot (`docker compose up -d`), then tap **Test**:
  - Google Gemini: `GEMINI_API_KEY`
  - OpenRouter: `OPENROUTER_API_KEY`
  - Local AI: no key, just its address

  A local AI (Ollama or LM Studio) is free but needs a powerful computer, and it plans less reliably. Cupboard photos need a model that can read images.
- **Allergies:** tap any of the 14 UK allergens, or type others under **Anything else**. They apply to the whole house from the next plan. Any dinner this week that contains one gets a red dot, so swap it. **Always check product labels**: the bot can only go by product names and recipes.
- **Diet:** pick any of clean eating, keto, low carb, coeliac (gluten free), vegetarian, vegan, pescatarian, halal, kosher style, dairy free, high protein, low calorie, low fat, low sugar, Mediterranean, paleo or low FODMAP. They're for the whole house, from the next plan: every dinner and recipe follows them, and products that break them aren't picked. Vegetarian, vegan, pescatarian, halal, kosher style, coeliac, dairy free and low FODMAP also keep snacks and deals in line. For halal, meat is searched as "halal ..." and anything not labelled halal is left out, so some meat may show as "not found". The bot reads product names, not ingredient lists, so **check labels**.
- **Spice:** how hot the grown-ups like it, from **No spice** to **Extra hot**. When children are eating, the recipe keeps a mild portion back for them. **Let the AI pick** goes back to no setting.
- **Dinner pictures:** switch the AI pictures on or off and choose who makes them under **Made by**. **Automatic** uses whichever company you have a key for:
  - **OpenAI** (`OPENAI_API_KEY`): about half a penny a picture on low quality.
  - **Google Gemini** (`GEMINI_API_KEY`): Google's image model.
  - **OpenRouter** (`OPENROUTER_API_KEY`): an image model on OpenRouter. If you use Claude through OpenRouter, the same key makes the pictures, because Claude can't make pictures itself.
  - **A local picture server:** free, if you run one with an OpenAI-style images API at the local AI address.

  Each dinner keeps its picture when it comes round again, so it's only paid for once.

  **Pictures of the key steps** adds a picture to 3 or 4 steps of each recipe (how browned the mince should be, how thick the sauce is, the finished plate), shown with those steps in cook mode. That's about 25 pictures a week, roughly 15p on low quality. Switch it off on its own if you just want the dinner pictures.
- **Appearance:** the look (**Rich and photo-led**, **Dark and premium**, **Bright and playful** or **Classic**, for the whole house), then light, dark or auto for this screen.

- **Move or back up:** import from an old bot, download a backup, and the **nightly backup** (see below).
- **Voice:** the Alexa phrases for cook mode, and **Voice add scripts**: a Home Assistant package for "Alexa, add bin bags" and Assist's "add bin bags to the shopping". Save it as `/config/packages/kitchen_voice_add.yaml`, restart Home Assistant, expose the "Kitchen add …" scripts to Alexa and make a routine for each. Make it again after adding Essentials buttons.

Under the week, **Swap the whole menu** replaces every dinner from today on with a completely new one (none of the old dinners come back that week). One-off changes for next week (takeaway nights, guests, theme nights, requests and votes), the **Christmas dinner planner** and, if you have children, the **Kids** tab are on **Week**.

### Nightly backup

Each night (03:30 to start) the bot copies its history, settings, config.json and the shop sign-ins into a `backups` folder next to `docker-compose.yml`, and keeps the last 14. It needs one line under `volumes:` in `docker-compose.yml` (the example file already has it):

```
      - ./backups:/app/backups
```

then `docker compose up -d`. To keep the backups on a NAS instead, mount the NAS share on this computer and point the line at it, for example `- /mnt/nas/kitchen-backups:/app/backups`.

A saved Tesco password is never included, but the backups do hold the shop sign-ins, so keep that folder private. To restore one, use **Settings → Move or back up → Import** with the `.tgz` file.

---

## 11. Updating, stopping and removing

**Update to the latest test version.** Your `.env`, `config.json`, data and Tesco sign-in are kept. If your `docker-compose.yml` is older than 2.0, add the backups line first (see **Nightly backup** above):

```
cd ~/kitchen-grocery-bot
git pull
docker compose up -d --build
```

**Stop the bot:** `docker compose down`. **Start it again:** `docker compose up -d`.

**Remove everything:** stop it, then delete the folder:

```
cd ~ && sudo rm -rf ~/kitchen-grocery-bot
```

The `sudo` is needed because some of the bot's files belong to Docker. Then delete the AI key you made for it. If you want to be certain the bot's Tesco sign-in can't be used again, change your Tesco password.

---

## 12. Troubleshooting

| Problem | What to do |
|---|---|
| `permission denied` running docker | Log out and back in after step 2 (or use `sudo docker ...`) |
| The build fails at "playwright install chrome" | Check it's a 64-bit Intel/AMD computer (`uname -m` should say `x86_64`) |
| Kitchen page won't open | `docker ps` shows `grocery-bot` running? Is `ADDRESS` right? Is the phone on the same Wi-Fi? |
| `{"error":"bad token"}` | The token in your command doesn't match `RUN_TOKEN` in `.env` (after changing `.env`, run `docker compose up -d`) |
| The run stops with a Tesco sign-in message | Step 6, steps 2 to 5 |
| The run stops with an AI message | Check your AI key and credit, or **Settings → AI → Test** |
| VNC won't connect | Port 5900 must not be blocked by a firewall on the bot computer; screen sharing only runs during step 6 |
| A dinner you don't want | Tap it, then **Swap**: the bot picks another and updates the basket |
| `config.json` is a folder, or "not a directory" errors | You started the bot before making `config.json`. Run `docker compose down`, `sudo rm -rf config.json`, `cp config.example.json config.json`, edit it, then `docker compose up -d` |
| Something else | `docker logs --tail 50 grocery-bot`, then report it (see [TESTING.md](TESTING.md)). Remove anything personal first |
