# Home Assistant and Echo Show (optional)

> **New in 2.4:** `sensor.tea_tonight` (Home Assistant app) also has `start_at`, `ready_at` and `started` (true after **Cook now**). A night before a delivery that moved later shows "Cupboard tea".
>
> **New in 1.3:** `sensor.tea_tonight` also has `breakfast`, `lunch` (when those are switched on) and `air_fryer` (`only`, `option` or empty).

> **Using the Home Assistant app version?** You don't need this page. The app makes the sensors and sends the phone notifications, the Meals calendar, Echo speech and timers by itself. For the Alexa voice answers and voice cook mode, use [`home-assistant/app/kitchen_voice.yaml`](../home-assistant/app/kitchen_voice.yaml). See [the app's guide](../kitchen_grocery_bot/DOCS.md). This page is for the Docker version.

Everything here is optional. The bot works on its own. With Home Assistant you also get:

- **"Tesco basket ready" on your phone** after the weekly run, with a **Skip this week** button.
- **The week's dinners in a Meals calendar,** a 4pm "tonight's tea" notification, and a reminder if the basket hasn't been checked out.
- **On an Echo Show:**
  - tonight's tea read out at 6:30am and 6pm, with the kitchen page opened
  - timers from cook mode
  - "time to start tea" and defrost reminders
- **Voice cook mode** ("Alexa, next step") through Home Assistant Cloud. This one is still experimental.

All the files are in the [`home-assistant`](../home-assistant) folder. Each contains placeholders you must replace with your own values:

| Placeholder | Replace with |
|---|---|
| `BOT_ADDRESS` | The bot computer's address, e.g. `192.168.1.50` |
| `grocery-CHANGE-ME-random-id` | Your own random webhook id (step 3) |
| `notify.mobile_app_YOUR_PHONE` | Your phone in the Home Assistant app. Find it in Developer tools → Actions: type `notify.mobile_app` |
| `YOUR_ECHO_DEVICE_ID` | Your Echo's device id: Settings → Devices & services → Devices → your Echo; it's the long code at the end of the page address |
| `notify.kitchen_speak` | Comes from naming your Echo "kitchen" (step 6). If yours has another name, use `notify.<name>_speak` |

The easiest way to edit Home Assistant's files is the **File editor** or **Studio Code Server** add-on.

---

## 1. Turn on packages

In `/config/configuration.yaml`, add this (or check it's already there):

```yaml
homeassistant:
  packages: !include_dir_named packages
```

## 2. The token

In `/config/secrets.yaml`, add the same value as `RUN_TOKEN` in the bot's `.env`:

```yaml
grocery_bot_token: "the-same-long-random-string"
```

## 3. Choose a webhook id

The bot sends its results to Home Assistant at a secret address (a "webhook"). Make up a random id. On the bot computer:

```
echo grocery-$(openssl rand -hex 8)
```

That gives something like `grocery-3f9a1c7e5b2d4a60`. Then:

1. In `home-assistant/automations/grocery_bot_result.yaml`, replace `grocery-CHANGE-ME-random-id` with your id.
2. In `home-assistant/packages/kitchen_interactive.yaml`, replace `grocery-CHANGE-ME-random-id-kitchen` with your id plus `-kitchen` on the end.
3. In the bot's `.env`, set the line below (`HA_ADDRESS` is your Home Assistant's address), then restart the bot with `docker compose up -d`:
   ```
   HA_WEBHOOK_URL=http://HA_ADDRESS:8123/api/webhook/your-id
   ```

## 4. The package files

1. Create the folder `/config/packages/`.
2. Copy in `grocery_kitchen.yaml` and `kitchen_interactive.yaml`.
3. Replace the placeholders in both.

## 5. The other configuration

From `configuration-snippets.yaml`:

- **The `rest_command:` block** (how Home Assistant starts the weekly run and the Skip button). Add it to `configuration.yaml` and replace `BOT_ADDRESS`.
- **The text helpers** (`input_text:`). Either paste them into `configuration.yaml`, or make them in Settings → Devices & services → Helpers → Create helper → Text (maximum length 255).
- **The Meals calendar.** Go to Settings → Devices & services → Add integration → **Local Calendar**, and name it `Meals`.

Then go to **Developer tools → YAML → Check configuration**. If it's valid, click **Restart**.

## 6. Echo Show (optional)

1. Add the **Alexa Devices** integration (Settings → Devices & services → Add integration) and sign in with your Amazon account.
2. Name the Echo Show **kitchen** in Home Assistant. That gives `notify.kitchen_speak`, which the bot's speech uses.
3. On the Echo, open the **Silk** browser and go to `http://BOT_ADDRESS:8787/kitchen` once. After that, "open Silk" reopens it.

## 7. The automations

For each file in `home-assistant/automations`:

1. Go to Settings → Automations & scenes → **+ Create automation → Create new automation**.
2. Open the **⋮ menu → Edit in YAML**.
3. Replace everything with the file's lines (everything below the comment lines at the top).
4. Replace the placeholders, then **Save**.

| File | What it does |
|---|---|
| `grocery_bot_weekly_run.yaml` | Sunday 13:00: starts the weekly run (use this **instead of** the cron line in the setup guide) |
| `grocery_bot_result.yaml` | "Tesco basket ready" with a Skip button; fills the helpers and the Meals calendar; tells you if the Tesco sign-in has expired or something went wrong; says if the order check found something missing (2.0.1: copy it again to get that line) |
| `grocery_bot_skip_button.yaml` | Skip clears the basket for that week |
| `tea_tonight_alert.yaml` | 4pm: tonight's tea and what to use |
| `kitchen_tea_and_menu.yaml` | 6:30am and 6pm: the Echo says tonight's tea and shows the kitchen page (needs the Echo) |

The order checks (Sunday evening and on delivery day) are inside `grocery_kitchen.yaml` already. If you set up the cron lines from the setup guide, remove them once Home Assistant is doing the work.

## 8. Check it works

- **Developer tools → States:** `sensor.grocery_shop` shows the shop total (after the first run).
- **Developer tools → Actions:** run `script.kitchen_tea_tonight`. The Echo should speak.
- **Run the weekly shop** (setup guide, step 7). You should get "Tesco basket ready" on your phone.

## Dashboard card (optional)

`home-assistant/dashboard-card.yaml` shows:

- tonight's dinner with its picture
- the dinner's calories and traffic lights
- any allergy warning
- the week's shop, offer savings and dinners per adult

To add it:

1. Open a dashboard and click the pencil (Edit).
2. Click **+ Add card**, scroll down to **Manual**, and paste the file's lines.
3. Click **Save**.

The package also gives you these:

- **`sensor.grocery_nutrition`:** the week's dinners in kcal per adult. Its attributes have the full breakdown.
- **`sensor.tea_tonight`:** now has the dinner's picture plus `kcal`, `lights`, `contains` and `allergy_warning` attributes.
- **The 4pm "Tea tonight" notification:** now includes the picture. The picture link points at the bot, so it only loads when your phone can reach the bot (at home, or over a VPN).

## Voice phrases (experimental)

"Alexa, start cooking", "Alexa, next step" and similar need **Home Assistant Cloud**:

1. Under Settings → Voice assistants → Alexa, expose the "Kitchen …" scripts.
2. In the Alexa app, make a routine for each phrase.

This hasn't worked reliably for everyone yet. Everything else works without it.

## Essentials by voice (new in 2.0)

"Alexa, add bin bags" and, with Home Assistant's own Assist, "add bin bags to the shopping":

1. On the kitchen page, open **Settings → Voice → Voice add scripts** and tap **Download** (or **Copy**). It's made for your bot's address and your Essentials buttons.
2. Save it as `/config/packages/kitchen_voice_add.yaml`. It uses `script.kitchen_say` from `grocery_kitchen.yaml`.
3. Restart Home Assistant.
4. For Alexa, expose the "Kitchen add …" scripts (Settings → Voice assistants → Alexa) and make a routine for each phrase, e.g. "Alexa, add bin bags" → Kitchen add bin bags. Assist understands "add <anything> to the shopping" straight away.
5. Make the file again after adding Essentials buttons.

Something new (not a button yet) gets a button under Other, with the shop's first match picked. The Echo says what it added.
