# Changes

The full list is in the repository's CHANGELOG.md.

## 3.1.0

- Explore 120 dinner ideas across 20 categories, filter by time, shuffle, save on this device or request a night. The planner fits requests around household rules. Titles are filtered but cannot confirm allergens.
- Choose six weekly menu styles, six new theme nights and a repeat gap from one to eight weeks. New weekly shortlists offer up to 14 choices.
- Settings → Shopping checks includes basket protection, a one-Sunday pause and an optional Docker fallback. The fallback is off by default. It checks from 13:15 until 14:15 London time for a missed start. It never retries a failed job or checks out.
- Keep additions protects increases and new lines in a recognised basket. Keep all also preserves existing quantities, which can include old groceries. Review first stops on changed or protected lines. Unknown baskets still pause.

## 3.0.1 (December 2026)

- Keep new and increased quantities in recognised baskets. Verify the combined basket and show the shop guide price.
- Show weekly failures on the dashboard. The authenticated weekly endpoint supports `?resume=1` for a matching saved plan.
- Match multipacks of spaghetti hoops in tomato sauce.

## 3.0.0 (December 2026)

- Our Kitchen adds a family dashboard, a meal carousel, swipe navigation and full-screen photos. The phone menu now has Home, Meals, Shop, Cook and More. Open Essentials from Home or Shop.
- Choose Sage, Midnight or Kitchen alongside the existing looks in Settings → Appearance. New installations use Sage and switch to Midnight in the evening. Saved preferences still apply. The optional greeting stays on this device.
- Tap Hands-free in a recipe and approve the microphone to use “next step”, “previous step” and “stop listening”. Your browser may send speech to its speech service. Voice and automatic screen wake require browser support and a secure connection. Use touch controls on ordinary LAN HTTP.
- Cooking times are estimates from timed steps. Tap a step picture to enlarge it. On the first step the finished meal appears if there is no step picture.

## 2.7.0 (December 2026)

- Start with an empty basket on upgrade. Refills and Skip now stop on unverified products or changed quantities.
- Retry interrupted fills using a per-change journal. Verify exact quantities before reporting success.
- Recheck substitutes against the existing budget limit and recalculate offers, meal costs and totals after filling.

## 2.6.1 (December 2026)

### Double check: no more doubles in the basket

- **Dinners and breakfast & lunch share their veg.** The breakfast and lunch list is now made knowing what the dinners buy, so it doesn't buy a second cucumber, more tomatoes, more green beans or another bag of potatoes.
- **If something is still bought twice, the waste check puts it on one line** with enough for everything. For example, one cucumber for Thursday's dinner and the lunches, or 2 bags of baby potatoes for two dinners and the lunches (it was 3 or 4 different bags). The recipe is told the pack is shared, so the dinner only uses what it needs.
- **Two dinners that want the same food in different packs** (cherry tomatoes and vine tomatoes, two kinds of baby potatoes) now get one product, with enough for both.
- **Breakfast fruit or milk that your weekly staples already bring** is taken out.
- You can see all of this in the receipt's **Waste check** card: what each item was for, and how much it saved.

### Better product picks

- **A one-word search no longer lands on a different food.** "Butter" picked *Butter, Garlic & Herb Baby Potatoes*. Now it only picks butter. The same goes for "milk" (not milk chocolate biscuits) and "garlic" (not garlic bread).
- **No Finest range unless you choose it.** If the dinner plan asks for "finest baby potatoes", the bot looks for ordinary baby potatoes. Your favourites still count.
- **"6 pack" means 6.** "Yogurt 6 pack" picked one 500g pot of natural yogurt. Now it picks a 6-pack. "Yoghurt" and "yogurt" now count as the same word.

### Snacks

- **Multipacks, not grab bags.** Snacks get a multipack or family bag, not the cheapest single bag. For example, Mini Cheddars 6 x 23g instead of one 45g grab bag.
- **Different biscuits.** If a snack's product was bought in the last 2 weeks and there's another good match, the bot picks the other one. So the variety biscuits change from week to week.
- **The weekly snack pick changes more.** The snacks you didn't get last week always come first, and last week's only fill any gaps. (Before, it sometimes started again from the whole list.)

## 2.6.0 (December 2026)

### Three new looks

- **Settings → Appearance** has three new looks, as well as the four you had:
  - **Fresh** (the new default): bright and clean, with big clear text, a coral **Cook now** button and tonight's photo beside the name.
  - **After Dark**: dark and glowing, with a big clock and a countdown ring. Easy to read across the room and easy on the eyes at night. Always dark.
  - **Cookbook**: warm and photo-led. Tonight's photo fills the card, with serif headings and a menu-card week.
- **On the kitchen screen**, the new looks add a big clock, and a **"Start cooking by 4:15pm · in 23 min"** bar on tonight's card (from 3 hours before). The tabs become a menu down the left-hand side, with icons.
- **Each screen can have its own look.** Under the looks, **Use it on** has **Every screen** or **This screen**. For example, use After Dark on the Echo Show and Fresh on your phone.
- **After Dark in the evening:** turn it on and pick the times (7pm to 7am to start with). Every screen switches to After Dark between those times, then goes back.
- The four older looks (Rich and photo-led, Dark and premium, Bright and playful, Classic) are still there. If you'd picked one before, you keep it.
- New fonts, built into the bot so they work without the internet: Inter, DM Sans and Gelasio (all SIL Open Font License).

## 2.5.0 (December 2026)

### Recipes from websites

- **A new Recipes tab** (on the phone, it's in **Week**, under Next week). Type what you fancy, tap **BBC Good Food**, **Jamie Oliver**, **Tesco Real Food** or **Pinch of Nom** to search that site, find a recipe you like, copy its link and paste it in. Links from other recipe sites work too.
- The bot reads the recipe from the page: its name, ingredients, method, how many it serves and how long it takes, plus the calories and nutrition if the site gives them. If a site won't let the bot in, paste the recipe's text instead, or take a photo of it.
- **Next week:** tap it on a recipe and Sunday's plan puts it in. Pick up to 7 to build the whole week from your picks; the planner fills any other nights as usual. The shopping is worked out from the recipe's own ingredients, scaled for who's eating that night, and the cupboard basics are left out. A pick that doesn't fit (more picks than cooking nights) waits for the week after.
- **This week:** pick a night and that dinner is swapped for the recipe, with the basket changed to match (before you check out).
- **Cook now:** opens cook mode with the site's own method and the amounts scaled for tonight ("Serves 2 adults and 1 child (the recipe is for 4; amounts scaled)"), with timers for each step.
- A dinner from a site keeps the site's recipe in cook mode (no AI rewrite), with "From BBC Good Food · Open the original" at the top.
- Allergies and diets still count: a recipe with something someone's allergic to is marked, and can't be planned.
- **Send a link straight from your phone:** on Android, share a recipe page to the Kitchen app. On iPhone, a Shortcut can open the Kitchen page with the link (see TESTING.md).
- Saved recipes from earlier versions are on the Recipes tab too. History now points there.

### Safety

- The bot fetches only the page you send it, once, when you add it. It still refuses addresses on your home network or the bot's own computer.

## 2.4.2 (December 2026)

- Fix: tonight's buttons (Cook now, How to make it…) always show on the kitchen screen, even with the delivery bar and Use it up showing.

## 2.4.1 (December 2026)

- Fix: the unpack bar and tile clear once everything is put away or marked missing, and breakfast, lunch and kids' lunch items are on the unpack screen.

## 2.4.0 (December 2026)

- **Cook now:** a button on tonight's card. Cook mode opens, the ready time moves to now plus the cooking time, the start-tea reminder is skipped, and the kitchen Echo says when tea will be ready.
- **A delivery slot changed in the Tesco app is followed:** this week's reminders and order checks move with it. If it moved to a later day, the dinners before it move on a night, and nights before it become cupboard teas.
- Fix: moving a dinner with a kids' tea moves the kids' tea's shopping too.

## 2.3.0 (December 2026)

- **Settings made easier:** folding sections with a one-line summary, search, an **i** on each setting saying what it does and when it applies, status checks at the top (sign-in, AI, plan, order check, backups, notifications) with fix buttons, a setup checklist for new testers, and a Kids section.

## 2.2.0 (December 2026)

- **Kids' lunch** (Settings → Household): an easy weekend lunch for the children (beans on toast, cheese toasties…), a different one each day and changed every week, on the lunch budget.
- **Add to this week:** kids' tea and kids' lunch switched on after Sunday's plan can go on the days left, without changing the dinners.
- Fix: "pasta" in the cupboard no longer counts as pasta sauce.

## 2.1.0 (December 2026)

- **Kids' tea** (Settings → Household): on the nights you choose, the children have their own easy tea (nuggets, fish fingers, pizza…), a different one each night and changed every week, and the dinner is just for the adults. It's bought with that night's shopping, inside the food budget.

## 2.0.1 (December 2026)

- **The order check:** every dinner gets its must-haves (taco shells and seasoning, rice for the curry, buns for the burgers…), the recipe steps are checked against the shopping, and the AI double-checks the rest.
- **Basket proof:** after every fill the real basket is read back and checked by product number. Missing things are tried again, and unavailable ones swapped for the next good match.
- **Order check card** on the Basket tab, with **Add it to the basket** and **Check the basket again**, plus a notification when something's missing.

## 2.0.0 (December 2026)

- **Swap the whole menu:** every dinner from today on replaced with a completely new menu, none of the old ones back that week, and the basket updated.
- **One of each kind a week:** never two stir fries, two curries, two pasta bakes and so on.
- **Settings → Household:** who eats each night, the delivery slot, quick nights, staples and "never use" foods, on the page. **Just me** plans for one.
- **Daily calories and 5 a day** on tonight's card and in the week.
- **Monthly spending** in History, against a monthly budget.
- **Essentials by voice:** "Alexa, add bin bags" or Assist's "add bin bags to the shopping" (Settings → Voice → Voice add scripts).
- **Cook once, eat twice**, a **use-by tracker**, **What can I make right now?**, **saved recipes**, a **Kids** tab, a **Tesco vs Sainsbury's price check** and a **Christmas dinner planner**.
- The bot's own nightly backup is off in the app: Home Assistant's backups cover it.

## 1.3.0 (December 2026)

### A new look (Settings → Appearance)

- **Three new looks**, plus the old one:
  - **Rich and photo-led** (the new default): warm colours, frosted glass over tonight's dinner photo, and serif headings.
  - **Dark and premium**: black with gold and emerald, and big numbers. It's always dark.
  - **Bright and playful**: sunny colours, chunky cards, and a colour for each day of the week.
  - **Classic**: the original green look.
- The look is saved for the whole house, so the Echo Show and every phone match. Light, Auto and Dark still work with Rich and photo-led, Bright and playful, and Classic.
- The fonts (Lora and Poppins, both under the SIL Open Font License) come with the bot, so the Echo Show doesn't need to fetch them from the internet.

### Breakfast and lunch (Settings → Breakfast and lunch)

- **Both are off unless you switch them on.** Each has its own weekly budget (£12 for breakfast and £25 for lunch to start), added on top of the dinner budget.
- **Breakfast styles:**
  - **Quick weekday breakfasts**: porridge, cereal, toast, yoghurt and fruit, in 5 minutes or less.
  - **Weekend fry-ups** on Saturday, Sunday or both. It's a veggie fry-up if the diet says so.
- **Lunch styles:**
  - **15-minute lunches**
  - **Healthy lunches**: salads, soups and wraps, with more veg and less fat, sugar and salt.
  - Lunch every day, on weekdays only (packed lunches), or at weekends only.
- **One shopping list for the week**, under **Breakfast & lunch** in the basket.
  - Anything the weekly staples already bring isn't bought twice.
  - If the list goes over budget, cheaper matches are picked.
  - Allergies and the house diet apply to breakfast and lunch too.
- **Where you see them:**
  - Today's breakfast and lunch are on tonight's card. Tap one for the steps, and for the carbs if carb counting is on.
  - Each day in the week list shows B: and L:.
  - The totals get a third ring.
  - Home Assistant's `sensor.tea_tonight` gains `breakfast` and `lunch`.
- **Update this week** plans breakfast and lunch straight away and adds them to the basket. If you've switched them off, it takes them out instead.

### Freezer ideas (Cupboard)

- **Take a photo of the freezer**, the same way as a cupboard: Cupboard → **Freezer**. The bot reads what's in it.
- **"Ideas from your freezer"** then suggests four dinners that use it up, each with the few extra things to buy. **Add to next week** puts your pick on next week's plan as a family request. Nothing is planned unless you choose it.
- Switch it off in Settings → Freezer.

### Price history

- **On the receipt:** anything 15% or more cheaper (or dearer) than its usual price is marked, for example **"30% cheaper than usual"**. Until a product has three weeks of history, the receipt says "than last time" instead of "than usual".
- **Tap any product with history** to see its price week by week. The chart marks offer weeks and shows the usual, lowest and highest prices.
- **History → This week against usual prices** lists the biggest drops and rises. The price watch rows open the chart too.
- Prices are remembered after each Sunday shop, so the marks appear from the second week.

### Oven or air fryer (Settings → Cooking → Cook with)

- **Oven** works as before.
- **Air fryer (no oven):** every dinner is planned for the hob and a family-size air fryer, with no big bakes or whole roasts. Recipes give the air fryer temperature, the time, batches, and when to shake halfway. Fry-ups use the air fryer too.
- **Oven and air fryer:** recipes add a complete air fryer method wherever it helps, for example for chips, chicken or fish. A **Cook it in: Oven | Air fryer** switch appears on tonight's card and in cook mode, and each screen remembers which one you picked.
- When you change this setting, tonight's recipe and the rest of the week's are rewritten for your kitchen.

### Also

- The same request can't be added to next week twice.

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
