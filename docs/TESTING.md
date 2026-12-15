# Testing guide

Thanks for trying it! This is what to try, what's still rough, and how to report problems.

## Week 1: the basics

Tick these off as you go:

- [ ] **Setup:** got through the [setup guide](SETUP.md) to a filled basket. Note anything confusing or wrong in the guide.
- [ ] **The basket:** do the products make sense? Are any wrong sizes, odd brands or missing items?
- [ ] **The plan:** are the dinners suitable for your household? Is the budget respected?
- [ ] **Swap:** swap one dinner. Did the basket update?
- [ ] **Kitchen page:** open it on a tablet or Echo Show and leave it open for a day. Did it keep up to date?
- [ ] **Phone app:** add it to your Home Screen. Did the welcome tour and the Home page make sense?
- [ ] **Cook mode:** cook at least one dinner with it. Were the steps clear and the timers right?
- [ ] **Check out:** check out on Tesco as normal. Within a few hours the app should show the order (if you set up the order check in setup step 8, or Home Assistant).

## Week 2 onwards: the extras

- [ ] **Who's eating:** on Week, mark a takeaway night and add a guest. Was nothing bought for the takeaway night, and was there more food for the guest?
- [ ] **Theme night:** pick one (Mexican, Indian and so on). Was the dinner on theme, with a mild option for children?
- [ ] **Delivery day:** use unpack mode. Did missing items go onto next week's shop?
- [ ] **Substitutions:** if Tesco substitutes something, was the recipe rewritten?
- [ ] **Cupboard:** photograph a cupboard. How accurate was the list?
- [ ] **Waste check:** did it remove anything? Was it right to? (**Put it back** undoes it.)
- [ ] **Price watch:** anything useful in More → Price watch?
- [ ] **Votes and requests:** did the family's requests show up in the next plan?
- [ ] **Nutrition:** do the calories and traffic lights on each dinner look sensible? Check the week's totals on Week (phone) or History.
- [ ] **Allergies:** turn one on (Settings → Allergies) and run a week. Was anything with it planned or bought? Did any product names slip through?
- [ ] **Dinner pictures:** do they look like the dinner? Try **New picture** on a recipe that looks wrong.
- [ ] **Step pictures:** in cook mode, do the key-step pictures match what the step says?
- [ ] **Diet:** if your house follows one, pick it in Settings → Diet and run a week. Did anything slip through in the plan, recipes or basket?
- [ ] **Spice:** set the spice dial. Were the dinners as hot as you asked, with a mild option for the children?
- [ ] **Offers:** any multibuys ("Any 3 for £5") used on the receipt? Do the savings match Tesco's?
- [ ] **AI (beta):** if you have a Gemini or OpenRouter key, or a local AI, try it in Settings → AI. Compare the plans.
- [ ] **Home Assistant / Echo** (if you set it up): did you get the notifications, the calendar and the speech?

## Sainsbury's testers (beta)

If you shop at Sainsbury's, please try these too (setup guide, step 6, shows how to switch):

- [ ] **Sign-in:** did the by-hand sign-in work first time? How long until it asked again?
- [ ] **The basket:** did everything land in your Sainsbury's basket, in the right quantities? Anything the bot said it added but isn't there?
- [ ] **Nectar Prices and offers:** do the receipt's Nectar Prices and "Any 3 for £5" style savings match what Sainsbury's shows at checkout?
- [ ] **Staples:** did it find sensible products for your staples by name?
- [ ] **Order:** after checking out, does the app show the order number and total?
- [ ] **Substitutions:** if Sainsbury's swaps or misses something, please send the bot's `data/orders-raw.json` (it has no password in it, but blank out anything personal) so this part can be finished.

## New in 2.6.1: please try

- [ ] **Doubles:** after Sunday's plan, look at the receipt. Is any food bought twice (tomatoes, cucumber, potatoes, peppers, salad)? Where the **Waste check** card says one buy covers a dinner and the lunches, was there enough?
- [ ] **Snacks:** did you get multipacks or family bags, not single grab bags? Are the biscuits different from last week?
- [ ] **Wrong matches:** is anything in the basket not what the search asked for (like butter-flavoured potatoes for "butter")? Tell me the search words and the product.

## New in 2.6: please try

- [ ] **The new looks:** try Fresh, After Dark and Cookbook (Settings → Appearance). Can you read tonight's dinner and the start time from across the kitchen? Does anything look broken or cut off, on the kitchen screen or your phone?
- [ ] **This screen:** set one screen to its own look, and check the others keep theirs.
- [ ] **After Dark in the evening:** turn it on. Did every screen switch at the start time and back in the morning?

## New in 2.5: please try

- [ ] **Recipes tab:** search one of the four sites, copy a recipe's link and paste it in. Did the name, ingredients, method and servings come through right? Which sites didn't work? (Paste the text instead, and tell me the site.)
- [ ] **Next week:** pick two or three recipes, then check Sunday's plan. Was each one in, on a sensible night? Was the shopping right for your household (not too much, not too little)? Anything bought that you already had?
- [ ] **This week:** swap a night for one of your recipes. Did the basket change to match?
- [ ] **Cook now:** were the scaled amounts sensible ("¾ onion", "1½ x 400g cans")? Did the timers match the steps?

**Send a recipe from your phone**

- **Android:** add the Kitchen page to your home screen (Chrome menu → Add to home screen → Install). Then on a recipe page tap **Share → Kitchen**. (Sharing to an app needs the Kitchen page on https, for example through Tailscale's https name.)
- **iPhone (a Shortcut):**
  1. Open the **Shortcuts** app and tap **+**.
  2. Tap the shortcut's name at the top, then **Rename** it to **Send to Kitchen**. Tap the **i** (or the settings icon) and turn on **Show in Share Sheet**. Set it to receive **URLs** and **Safari web pages**.
  3. Add the action **URL encode** (it encodes the **Shortcut Input**).
  4. Add the action **Text** and type your Kitchen address followed by `/kitchen?import=`, then insert the **URL Encoded Text** variable straight after it. For example: `http://192.168.1.50:8787/kitchen?import=` + URL Encoded Text.
  5. Add the action **Open URLs** (it opens the **Text**).
  6. Tap **Done**. On a recipe page in Safari, tap **Share → Send to Kitchen**. The Kitchen page opens on the Recipes tab and reads the recipe.

## New in 2.4: please try

- [ ] **Cook now:** tap it on tonight's card when you start tea. Was the ready time about right? Did the kitchen Echo say it, and did the "time to start tea" reminder stay quiet?
- [ ] **A moved delivery:** if you change your slot in the Tesco app after checking out, did the bot notice within a few hours? Did the delivery time and reminders change? If it moved to a later day, were the dinners moved sensibly?
- [ ] **If it didn't notice:** reading the slot from Tesco's order is new, and Tesco doesn't document what its orders look like. Please send `data/orders-raw.json` (blank out anything personal) so it can be fixed.

## New in 2.3: please try

- [ ] **Settings:** is it easier to find things now? Try the search, and tap a few **i** buttons. Is anything still unclear?
- [ ] **Status checks:** do the checks at the top match what you see (sign-in, AI, backups, notifications)? Did the fix buttons take you to the right place?
- [ ] **New testers:** did the setup checklist cover what you needed to do first?

## New in 2.2: please try

- [ ] **Kids' lunch:** turn it on in Settings → Household. Were the amounts right for your children? Did the receipt show it under breakfast and lunch?
- [ ] **Add to this week:** turn kids' tea or kids' lunch on after Sunday's plan, then tap **Add to this week**. Did the dinners stay the same and the basket get topped up?

## New in 2.1: please try

- [ ] **Kids' tea:** turn it on in Settings → Household. On the kids' tea nights, did the basket have the children's food in sensible amounts? Was the adults' dinner the right size for just the adults?
- [ ] **Favourites:** untick one and add your own. Did the next plan follow it? Did the children get something different each night and each week?

## New in 2.0.1: please try

- [ ] **Order check:** after Sunday's run, open the Basket tab. Is the order check card green? If it's red, was it right about what was missing?
- [ ] **Must-haves:** look at a taco, fajita, curry or burger night. Did it have everything you'd need to cook it (shells, wraps, seasoning, rice, buns)? Did anything get bought that you already had in the cupboard?
- [ ] **Check the basket again:** remove something from your Tesco basket by hand, then tap **Check the basket again**. Did it spot it? Did **Try adding it again** put it back?

## New in 2.0: please try

- [ ] **Swap the whole menu:** try it on a week you don't fancy. Was the new menu completely different, with nothing you'd swapped out coming back? Did the basket update?
- [ ] **One of each kind:** over a few weeks, does any plan ever have two stir fries, two curries or two pasta bakes?
- [ ] **Household:** set who eats each night in Settings → Household, or tap **Just me**. Did the next plan buy the right amounts? If you cook for one, were the packs small enough, with little waste?
- [ ] **Daily calories and 5 a day:** with breakfast and lunch on, does the "Today ~kcal" on tonight's card look sensible?
- [ ] **Monthly spending:** does History → Monthly spending match what you've spent this month?
- [ ] **Nightly backup:** add the backups line to docker-compose.yml, tap **Back up now**, and check a `.tgz` file appears in the `backups` folder.
- [ ] **Voice add:** make the voice add scripts (Settings → Voice) and try "Alexa, add bin bags". Did it land on the Essentials list with a sensible product?
- [ ] **Cook once, eat twice:** switch it on. Was the double batch big enough for both nights, and was the reheating clear?
- [ ] **Use-by tracker:** after a delivery, do the use-by estimates look right against the packs? Were the swap suggestions useful?
- [ ] **What can I make right now?** Try it before a shop. Were the ideas doable with what you had?
- [ ] **Saved recipes:** import a recipe from a link and from a cookbook photo. Was anything missed or mangled? Try **Plan it**.
- [ ] **Kids tab:** let the children pick kids' night. Did the pick turn up on the right night? Do they like the sticker chart?
- [ ] **Price check:** does the Tesco vs Sainsbury's comparison in History look believable? Report any products matched to the wrong thing.
- [ ] **Christmas dinner:** plan it with your real numbers. Are the amounts and timings realistic for your oven or air fryer?

## New in 1.3: please try

- [ ] **Looks:** which look do you keep (Settings → Appearance)? Does anything look wrong or hard to read on your screen, in light or dark?
- [ ] **Breakfast and lunch:** switch them on, then tap **Update this week**. Do the ideas suit your family? Did the shopping fit the budgets? Did anything get bought twice?
- [ ] **Freezer ideas:** photograph the freezer (Cupboard → Freezer). Did it read the packs? Were the ideas any good, and did **Add to next week** put the dinner on next week's plan?
- [ ] **Price history:** after two Sunday shops, do the "cheaper than usual" marks look right? Tap a product to see the chart.
- [ ] **Air fryer:** set Settings → Cooking → Cook with. Are the air fryer temperatures and times right for your air fryer?

## Home Assistant app testers

If you try the app version ([its guide](../kitchen_grocery_bot/DOCS.md)), please check:

- [ ] **Install:** did it build and start? How long did the build take, and on what machine?
- [ ] **Kitchen in the sidebar:** do the pages, pictures, cook mode and Settings all work, on the PC and in the phone app?
- [ ] **Sensors:** do the `sensor.grocery_*` and `sensor.tea_tonight` sensors appear and update after the weekly shop?
- [ ] **Notifications:** did "basket ready" and "what's for tea" reach your phone, and does tapping one open Kitchen? Does the dinner picture show away from home?
- [ ] **Echo:** does "time to start tea" speak, and do cook mode timers start on the Echo?
- [ ] **Sign-in:** did Settings → Sign in work for your shop?
- [ ] **Moving:** if you came from the Docker bot, did the import bring your history and sign-in across?

## Known rough edges

- **Tesco sign-in:** it lasts a few weeks, then needs doing again by hand (setup guide, step 6). The Saturday sign-in check warns you first.
- **Tesco changes:** if Tesco changes its website, filling the basket can break until basketeer is updated.
- **Sainsbury's (beta):** new in 0.11 and only tested against Sainsbury's real product data, not a real basket yet. Substitutions and missing items aren't read from Sainsbury's orders yet, and Home Assistant's messages still say Tesco.
- **Local AI:** small local models often get the format wrong or go over budget. The bot retries, but it can fail.
- **Phone app notifications:** these need https (Tailscale or similar), which isn't covered in this release. Home Assistant notifications work without it.
- **Voice cook mode** ("Alexa, next step") is experimental.
- **Prices** are the shop's at the time of the run; the checkout total can differ slightly.
- **Raspberry Pi** isn't supported, for Docker or the Home Assistant app.
- **Use-by dates (new in 2.0)** are estimates from typical shelf life, not read from the packs. The date on the pack always wins.
- **The price check (new in 2.0)** matches products by name and size, so some matches won't be like-for-like. It's a guide, not a quote.
- **Christmas dinner timings (new in 2.0)** come from the AI: check cooking times against the meat's own label.
- **Home Assistant app (new in 1.2):** tested against a copy of Home Assistant's app setup, not every real installation yet. The Tesco sign-in needs port 5900 switched on while you sign in.

## Reporting a problem

Use **Issues → New issue** on the GitHub repository and pick **Bug report** or **Idea**. Please include:

1. **What you did** and **what happened.**
2. **What you expected.**
3. **The version:** the top entry of [CHANGELOG.md](../CHANGELOG.md), or `git log -1 --oneline` in the bot folder.
4. **The last part of the log:**
   ```
   docker logs --tail 80 grocery-bot
   ```
5. **A screenshot,** if it's about the screen.

**Issues are public. Before you post,** check the log and screenshot for your email, address, postcode, AI key and run token. Blank them out. Never post anything from the `basketeer` or `sainsburys` folders. See [Safety and privacy](SAFETY.md).

## Useful commands

| What | Command |
|---|---|
| Is it running? | `docker ps` |
| Recent log | `docker logs --tail 80 grocery-bot` |
| Watch the log live | `docker logs -f grocery-bot` (Ctrl+C to stop watching) |
| Restart | `docker compose restart` |
| Is the AI working? | Settings → AI → **Test** |
| Is the shop sign-in OK? | Settings → Tesco (or Sainsbury's) sign-in → **Check now** |
| Sign in to Sainsbury's | `docker exec -it grocery-bot sh /app/sainsburys-signin.sh` |
