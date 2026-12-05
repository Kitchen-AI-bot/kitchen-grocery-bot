# Changes

The full list is in the repository's CHANGELOG.md.

## 1.2.0 (December 2026)

### Home Assistant app (everything in Home Assistant)

- **The bot runs as a Home Assistant app.** It doesn't need a separate computer or Docker. Add this repository in Settings → Apps → App store → Repositories and install **Kitchen grocery bot**. Home Assistant builds it on your machine (amd64).
- **Kitchen in the sidebar.** The kitchen page opens inside Home Assistant (ingress), on the PC and in the phone app. Port 8787 stays on for the Echo Show.
- **No YAML for the main features.** The app makes these sensors itself: `grocery_shop`, `grocery_meals`, `tea_tonight`, `grocery_order`, `grocery_order_changes`, `grocery_nutrition`, `grocery_costs` and `grocery_bot`. It also does these jobs straight through Home Assistant:
  - phone notifications (tapping one opens Kitchen; dinner pictures work away from home through Home Assistant's media folder)
  - the Meals calendar
  - speech on the kitchen Echo
  - Alexa timers from cook mode
  - order-change alerts
- **Its own schedule.** The weekly shop runs at the day and time set in the app's options (Sunday 13:00 by default). Order checks run on Sunday at 8pm and on delivery day (3pm, just before the slot and just after it). "What's for tea" goes to your phone at a time you pick.
- **Settings in the app's Configuration tab:** shop, AI keys, phone, calendar, Echo, the weekly time and the screen sharing password.
- **Sign in from the kitchen page:** Settings → **Sign in**.
  - Tesco opens the bot's sign-in window with screen sharing; you sign in yourself, then tap Done.
  - Sainsbury's gives the link and a box to paste the address back.
  - Both are still by hand.
- **Move or back up** (Settings): import the old bot's `data`, `config.json` and sign-in from a `.tgz`, or download a backup. Links and anything outside those folders are refused.
- The Docker version still works as before. The optional `home-assistant/app/kitchen_voice.yaml` adds the Alexa voice answers and voice cook mode for app users.

### Carb counting (Settings → Carb counting)

- For diabetes: carbs, sugars and fibre per portion for adults, children and toddlers, plus 10g carb portions (CP). They show on every dinner, in the week, in cook mode and in Home Assistant. Off by default.
- The numbers are estimates from the recipe and not for insulin doses. The page says so.

### Costs and saving (History)

- A full breakdown: the week's total, what Clubcard or Nectar and offers saved, the waste check's saving, how much was own brand, where the money goes by aisle, and the cost of each dinner and per head.
- **Where to save:** own-brand swaps like for like with the same pack size, and near-miss offers on long-life things.
- **Brands** (Settings): Branded, Mixed (the usual) or **Super saver** (own brand and value lines wherever there's a good match). History works out what Super saver would have saved this week.
- **Coupons and offers:** offers in this week's basket, offers on things you usually buy, and this week's deals.

### Also

- **Skip this week** at the bottom of the Receipt tab empties the basket. You tap it twice to confirm.
