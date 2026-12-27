# Kitchen grocery bot

A home assistant for the weekly food shop. Every week it:

1. **Plans 7 family dinners** with AI, fitted to your household, budget, dislikes and the current Tesco Clubcard deals.
2. **Fills your Tesco basket** (or Sainsbury's, in beta) with the real products and prices, within your budget.
3. **Writes a step-by-step recipe** for each dinner, with timers.
4. Shows it all on a **kitchen page** for a tablet or Echo Show, and a **phone app** you add to your Home Screen.

**It never pays.** It fills the basket and stops. You check out on Tesco yourself.

> [!IMPORTANT]
> **This is an unofficial hobby project.** It isn't made, endorsed or supported by Tesco or Sainsbury's.
>
> - **Unofficial access:** it works with your Tesco account through [basketeer](https://www.npmjs.com/package/basketeer), or your Sainsbury's account through [pysainsburys](https://github.com/pantherale0/pysainsburys), both unofficial third-party tools. Automating your account may not be allowed by the shop's terms, and either shop can change things at any time and break it.
> - **Your own risk:** always check the basket before you check out.
>
> This is **version 3.1.0**. It's still a young hobby project, so expect the odd rough edge.

## 3.1.0

- Explore 120 dinner ideas across 20 categories, filter by time, shuffle, save on this device or request a night. The planner fits requests around household rules. Titles are filtered but cannot confirm allergens.
- Choose six weekly menu styles, six new theme nights and a repeat gap from one to eight weeks. New weekly shortlists offer up to 14 choices.
- Settings → Shopping checks includes basket protection, a one-Sunday pause and an optional Docker fallback. The fallback is off by default. It checks from 13:15 until 14:15 London time for a missed start. It never retries a failed job or checks out.
- Keep additions protects increases and new lines in a recognised basket. Keep all also preserves existing quantities, which can include old groceries. Review first stops on changed or protected lines. Unknown baskets still pause.

## 3.0.0 (December 2026)

- Our Kitchen adds a family dashboard, a meal carousel, swipe navigation and full-screen photos. The phone menu now has Home, Meals, Shop, Cook and More. Open Essentials from Home or Shop.
- Choose Sage, Midnight or Kitchen alongside the existing looks in Settings → Appearance. New installations use Sage and switch to Midnight in the evening. Saved preferences still apply. The optional greeting stays on this device.
- Tap Hands-free in a recipe and approve the microphone to use “next step”, “previous step” and “stop listening”. Your browser may send speech to its speech service. Voice and automatic screen wake require browser support and a secure connection. Use touch controls on ordinary LAN HTTP.
- Cooking times are estimates from timed steps. Tap a step picture to enlarge it. On the first step the finished meal appears if there is no step picture.

For offline layout tests, install the project dependencies and Chrome and run `node tests/kitchen.cjs`. Microphone and wake lock are simulated.

## Basket checks in 2.7

Start the first fill after upgrading with an empty basket. Finish any existing shop first. Older versions recorded product numbers without quantities, so the bot cannot safely take over a non-empty basket from them.

The bot checks products and quantities before changing or clearing the basket. In a recognised basket, new and increased lines become protected minimum quantities. If the same product is planned, the larger quantity wins. The planned total excludes additional manual items. Review the shop guide price. Skip pauses on manual lines. Avoid editing while a fill runs. The shop does not make a read and a write one indivisible operation.

After an interruption, retry the same fill. The local journal in data/basket-owned.json lets the bot recognise the last confirmed state or one pending change. A retry uses absolute quantities. It does not undo earlier changes. Keep the data directory persistent and use one bot instance per account.

Substitutions are checked against the existing limit of 115% of the weekly budget plus day-meal allowance combined. Essentials and Christmas items remain outside that limit. Offers and prices are estimates. Check the shop total before paying. Extra verification reads can make fills slower.

Run the offline regression suite with `npm test` from the repository root. The command test uses a temporary simulated shop.

## What's new in 2.6

- **Three new looks** in Settings → Appearance: **Fresh** (the new default; bright and clear), **After Dark** (dark, with a big clock and a countdown) and **Cookbook** (warm and photo-led). On the kitchen screen they add a big clock, a "start cooking in N minutes" bar and a menu down the side. Each screen can have its own look, and **After Dark in the evening** switches every screen to After Dark at night. The older looks are still there.
- **2.6.1, a double check on the basket:** dinners and breakfast & lunch share their veg instead of buying it twice (one cucumber, not two; 2 bags of baby potatoes, not 4). Snacks get multipacks instead of single grab bags, the biscuits change from week to week, and a search for "butter" only picks butter.

**Updating:** `git pull`, then `docker compose up -d --build`. Nothing else to change.

## What's new in 2.5

- **Recipes from websites:** a new Recipes tab. Search BBC Good Food, Jamie Oliver, Tesco Real Food or Pinch of Nom (or use any recipe site), copy a recipe's link and paste it in. Then tap **Next week** (Sunday's plan puts it in; pick 7 to build the whole week), **This week** (swap a night for it) or **Cook now** (the site's method, with the amounts scaled for tonight). The shopping is worked out from the recipe, for the people eating that night.

**Updating:** `git pull`, then `docker compose up -d --build`. Nothing else to change.

## What's new in 2.4

- **Cook now:** tap it on tonight's card when you start cooking. Cook mode opens, the ready time moves to match, the start-tea reminder is skipped, and the kitchen Echo says when tea will be ready.
- **Changed your delivery slot in the Tesco app?** The bot notices (it reads the order every few hours after checkout) and this week follows it. If the delivery is now on a later day, the dinners before it move on a night, and the nights before it become cupboard teas. Next week uses your usual slot again.

- **2.4.1 and 2.4.2:** unpacking clears once everything is put away (breakfast, lunch and kids' lunch items are on the unpack screen too), and tonight's buttons always show on the kitchen screen.

**Updating:** `git pull`, then `docker compose up -d --build`. Nothing else to change.

## What's new in 2.3

- **Settings made easier:** sections fold shut with a one-line summary, there's a search box, and most settings have an **i** that explains what they do and when they apply. Status checks at the top show whether the sign-in, AI, backups and notifications are OK, with a button to fix anything that isn't. New testers get a short setup checklist. **Updating:** `git pull`, then `docker compose up -d --build`.

## What's new in 2.2

- **Kids' lunch** (Settings → Household → Kids' lunch): an easy lunch for the children on the days you pick (Saturday and Sunday to start with), such as beans on toast or a cheese toastie. There's a different one each day, changed every week, and it's paid from the lunch budget.
- **Add to this week:** switched on kids' tea or kids' lunch after Sunday's plan? Settings → Household → This week adds them to the days left without changing the dinners.

**Updating:** `git pull`, then `docker compose up -d --build`. Nothing else to change.

## What's new in 2.1

- **Kids' tea** (Settings → Household → Kids' tea): on the nights you choose (Friday to Sunday to start with), the children have their own easy tea, such as chicken nuggets, fish fingers or pizza, and the planned dinner is just for the adults. There's a different one each night, changed every week, from favourites you can switch off or add to. It's bought with that night's shopping, inside the food budget. **Updating:** `git pull`, then `docker compose up -d --build`. Nothing else to change.

## What's new in 2.0.1

- **The order check:** every dinner gets what it needs (taco shells and seasoning for tacos, rice for the curry, buns for the burgers…), the recipe steps are checked against the shopping list, and the AI double-checks the rest. After every fill, the bot reads your real basket back and checks every product is there. A card on the Basket tab shows anything missing, with a one-tap fix. **Updating:** `git pull`, then `docker compose up -d --build`. Nothing else to change.

## What's new in 2.0

- **Swap the whole menu:** don't fancy any of it? Every dinner from today on is replaced with a completely new menu, and none of the old ones come back that week.
- **One of each kind a week:** never two stir fries, two curries, two pasta bakes and so on in the same week.
- **Household setup on the page** (Settings → Household): who eats each night, the delivery slot, quick nights, the weekly staples and "never use" foods, with no config.json editing. **Just me** plans for one.
- **Daily calories and 5 a day** for the whole day on tonight's card and in the week.
- **Monthly spending** in History, against a monthly budget.
- **Nightly backup** to a folder, which can be on your NAS. It needs one new line in docker-compose.yml (see SETUP.md).
- **Essentials by voice:** "Alexa, add bin bags", or "add bin bags to the shopping" with Home Assistant's Assist.
- **Cook once, eat twice:** one double batch a week becomes another night's tea or the next day's lunch.
- **Use-by tracker:** fresh things that won't last until their dinner get a swap, and a nudge the evening before they run out.
- **What can I make right now?** A fridge photo plus the cupboard and freezer lists: dinner tonight with nothing to buy.
- **Recipes from websites** (BBC Good Food, Jamie Oliver, Tesco Real Food, Pinch of Nom and others), a cookbook photo or pasted text: plan them for next week, swap one into this week, or cook one now, scaled for who's eating.
- **Kids tab:** kids' night picks from picture cards, and a "tried something new" sticker chart for each child.
- **Tesco vs Sainsbury's:** the same basket priced at the other shop after Sunday's plan. It only tells you.
- **Christmas dinner planner:** the menu with amounts, a timeline worked back from when you eat, and the shopping split across two weeks.

**Updating:** on Docker, add the backups line to docker-compose.yml (SETUP.md, "Nightly backup"), run `git pull`, then `docker compose up -d --build`. In the Home Assistant app, tap **Update**. After updating, look at **Settings → Household** first.

## What's new in 1.3

- **A new look** (Settings → Appearance): **Rich and photo-led**, **Dark and premium**, **Bright and playful**, or **Classic**. The look is set for the whole house.
- **Breakfast and lunch** (Settings, off unless you switch them on). Each has its own budget. Breakfast can be quick weekday breakfasts and weekend fry-ups; lunch can be 15-minute lunches or healthy lunches. They go in the basket under Breakfast & lunch.
- **Freezer ideas:** photograph the freezer (Cupboard → Freezer) and the bot suggests dinners that use it up. Add the ones you like to next week.
- **Price history:** "30% cheaper than usual" on the receipt, and tap any product to see its price week by week.
- **Oven or air fryer** (Settings → Cooking): recipes and plans for an air fryer instead of an oven, or both, with a switch on tonight's card.

## What's new in 1.2

- **Home Assistant app:** the whole bot can now run inside Home Assistant, with no separate computer, Docker or YAML. Kitchen is in the sidebar. The app makes the sensors itself and sends phone notifications, the Meals calendar, Echo speech and Alexa timers straight through Home Assistant. Settings are in the app's Configuration tab, and you sign in to the shop from the kitchen page. See [the app's guide](kitchen_grocery_bot/DOCS.md).
- **Carb counting** (for diabetes): carbs, sugars, fibre and 10g carb portions for adults, children and toddlers on every dinner (Settings → Carb counting, off by default).
- **Costs and saving** (History): where the money goes, what offers saved, own-brand swaps, a **Brands** setting with **Super saver**, and this week's coupons and offers.
- **Skip this week** on the Receipt tab, and **Move or back up** in Settings.

**Moving to the Home Assistant app?** Follow [step 5 of its guide](kitchen_grocery_bot/DOCS.md#5-moving-from-the-docker-bot). **Staying on Docker?** Update with `git pull` and then `docker compose up -d --build`.

## What's new in 1.1

- **Diet:** choose clean eating, keto, low carb, coeliac (gluten free), vegetarian, vegan, pescatarian, halal, kosher style, dairy free, high protein, low calorie, low fat, low sugar, Mediterranean, paleo or low FODMAP for the whole house (Settings → Diet). Every dinner, recipe and product follows it.
- **Spice dial:** No spice, Mild, Medium, Hot or Extra hot for the grown-ups, with a mild portion kept back for the children (Settings → Spice).
- **Step pictures:** cook mode shows an AI picture for the 3 or 4 key steps of each recipe, so you can see what it should look like. About 15p a week; switch it off in Settings → Dinner pictures.

After updating to 1.1, look at **Settings → Diet** and **Settings → Spice**.

## What's new in 0.11

- **Sainsbury's (beta):** set `"shop": "sainsburys"` in `config.json` and the bot fills a Sainsbury's basket instead, with Nectar Prices and Sainsbury's offers (including mix-and-match). You sign in by hand on Sainsbury's own page: [setup guide, step 6](docs/SETUP.md#or-shop-at-sainsburys-instead-beta). Tesco stays the default, and nothing changes if you shop there.
- The app, notifications and recipes say which shop you use, and Clubcard or Nectar to match.

Updating to 0.11 adds a small Python part for Sainsbury's to the build.

## What's new in 0.10

- **Dinner pictures:** an AI picture of every dinner, behind tonight's card, on the week list and in the recipe. They're made by OpenAI, Google Gemini, OpenRouter (the same key as Claude) or your own picture server, whichever you have. They cost a few pence a week, and you can switch them off in Settings.
- **Nutrition:**
  - calories, protein, fat, sugar, salt and fibre for every dinner
  - red/amber/green traffic-light labels
  - the week's totals per adult and child, with a chart over the weeks
- **Allergies:** choose any of the 14 UK allergens (or your own) for the whole house. Nothing with them is planned or picked, and anything that slips through is flagged. Always check labels.
- **More Tesco offers:** multibuys like "2 for £3.25 or 3 for £4.50", "Any 3 for £5" and "Buy 1 get 1 free", including mix-and-match across products. "£1.75 Save 25%" Clubcard prices now count too.
- **Home Assistant:** a nutrition sensor, the dinner picture in the 4pm notification, and a dashboard card.
- **Version number** at the bottom of the app.

After updating to 0.10, look at **Settings → Allergies** and **Settings → Dinner pictures**.

Every change is listed in the [changelog](CHANGELOG.md) and on the [Releases](https://github.com/Kitchen-AI-bot/kitchen-grocery-bot/releases) page.

![Kitchen screen](screenshots/kitchen-screen.png)

| Phone: Home | Cook mode | Who's eating | Welcome |
|---|---|---|---|
| ![](screenshots/phone-home.png) | ![](screenshots/phone-cook-mode.png) | ![](screenshots/phone-whos-eating.png) | ![](screenshots/phone-welcome.png) |

## What it can do

- **Weekly plan:** Monday to Sunday, portions for who's actually eating each night, quick dinners on busy nights, no repeats of recent weeks, and never two of the same kind of dinner in a week. Swap one dinner or the whole menu.
- **Budget:** real Tesco and Clubcard prices (or Sainsbury's and Nectar); it re-plans if the week goes over.
- **Who's eating:** mark takeaway or out nights (nothing is bought for them), add guests, and pick **theme nights** (Indian, Mexican, Italian, Chinese, Thai and more).
- **Cooking:** step-by-step cook mode with timers and pictures of the key steps, a reminder when it's time to start, and recipes rewritten if the shop substitutes an ingredient.
- **Saving money:**
  - Clubcard deals and multibuys ("Any 3 for £5", "3 for 2") come first, including mix-and-match offers across products.
  - A **waste check** takes out doubles (including the same fresh food bought for a dinner and for lunch), things already in your cupboard and long-lasting things you bought recently.
  - A **price watch** spots price rises and offers.
- **Nutrition:** calories, protein, fat, sugar, salt and fibre for every dinner, with traffic-light labels, the week's totals per adult and child, and a history.
- **Allergies:** mark any of the 14 UK allergens (or anything else) for the whole house. Nothing with them is planned or picked, and products that name them get a "check label" tag.
- **Diet and spice:** 17 diets (keto, vegetarian, halal, coeliac and more) and a spice dial from no spice to extra hot.
- **Dinner pictures:** an AI picture of each dinner on the kitchen screen and phone (OpenAI, a few pence a week; can be switched off).
- **Cupboard:** keep a list of what you've got, or **photograph a cupboard** and the AI lists it.
- **Delivery day:** unpack mode to tick things off. Anything missing goes on next week's shop.
- **Family:** votes and requests for next week's dinners, ratings (including the kids' faces), kids' night and sticker charts, a spending history with a monthly report, a photo cookbook and saved recipes.
- **Using things up:** a use-by tracker after each delivery, "what can I make right now?" from a fridge photo, freezer ideas, and cook once, eat twice.
- **Christmas dinner planner:** menu, amounts, a timeline for your oven or air fryer, and the shopping.
- **AI choice (beta):** OpenAI by default, or Google Gemini, OpenRouter (Claude and others) or a free local AI.
- **Backups:** a nightly copy to a folder of your choice, such as a NAS.
- **Optional extras:** essentials by voice, Home Assistant notifications (with the dinner's picture), the Meals calendar, a dashboard card, and Echo Show speech and timers.

## What you need

**Two ways to run it:**

- **As a Home Assistant app** (the easiest, if you have Home Assistant OS on an Intel or AMD machine). Everything is inside Home Assistant: [the app's guide](kitchen_grocery_bot/DOCS.md).
- **With Docker** on any always-on computer: the [setup guide](docs/SETUP.md).

For Docker you need:

- **A computer that stays on:** a mini PC, an old laptop, a NAS or a virtual machine running 64-bit Linux on an Intel or AMD processor. Raspberry Pi and other ARM computers aren't supported yet.
  - It needs about 4 GB of memory and 10 GB of disk space.
- **Docker** on that computer. The guide shows how to install it.
- **A Tesco account** with home delivery in your area (or a Sainsbury's one, in beta).
- **An AI key:** OpenAI is the default. A week usually costs pennies; you can set a spending limit on your AI account.
- **Optional:** Home Assistant, an Echo Show, and the Home Assistant phone app.

## Get started

1. **[Safety and privacy](docs/SAFETY.md):** please read this first.
2. **[Home Assistant app](kitchen_grocery_bot/DOCS.md):** install it from Home Assistant's app store, step by step.
3. **[Setup guide (Docker)](docs/SETUP.md):** from nothing to your first basket, step by step.
4. **[Home Assistant and Echo for the Docker version](docs/HOME-ASSISTANT.md):** optional extras (the app does these itself).
5. **[Testing](docs/TESTING.md):** what to try, and how to report problems.
6. **[Changes](CHANGELOG.md):** what's new in each release.

## Important

- **Not affiliated with Tesco or Sainsbury's.** It uses [basketeer](https://www.npmjs.com/package/basketeer) for Tesco and [pysainsburys](https://github.com/pantherale0/pysainsburys) (Apache-2.0) for Sainsbury's, both unofficial third-party tools. Either shop can change things at any time and break it. Automating your account may not be allowed by the shop's terms, so you use it at your own risk.
- **You sign in by hand,** in a browser you control. The bot never stores or types your password.
- **Your data stays on your computer:** your plans, history, sign-in and keys. The AI company sees the dinner-planning requests (see [Safety and privacy](docs/SAFETY.md)).
- **Keep it on your home network.** Don't open ports 8787 or 5900 to the internet.

## Help, ideas and problems

- **Something not working, or an idea:** open an [issue](https://github.com/Kitchen-AI-bot/kitchen-grocery-bot/issues/new/choose). Issues are public, so blank out your email, address, AI key and run token in anything you paste.
- **A security problem:** please report it privately (see [SECURITY.md](SECURITY.md)), not in a public issue.
- **Code changes:** pull requests are welcome. Please open an issue first for anything big, so we can agree on it before you spend time on it.

## Licence

[MIT](LICENSE): free to use, change and share, with no warranty. Tesco is a trademark of Tesco Stores Limited, and Sainsbury's and Nectar are trademarks of J Sainsbury plc and its group. This project isn't connected to either. The Sainsbury's part installs [pysainsburys](https://github.com/pantherale0/pysainsburys) by Jordan Harvey, under the Apache-2.0 licence.
