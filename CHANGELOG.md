# Changes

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

### Fixes

- **Tonight's buttons always show on the kitchen screen (Echo Show).** When the delivery bar and Use it up were both showing, tonight's card got squeezed and **Cook now**, **How to make it** and the other buttons were cut off. A bigger screen, like a computer, still showed them. Now the ingredients scroll inside the card and the buttons stay in view, the week card gives up its space first, and the left-hand side scrolls if it still doesn't all fit.

## 2.4.1 (December 2026)

### Fixes

- **Unpacking now clears when you're done.** Once everything is ticked off (or marked missing), the delivery bar on the kitchen screen and the "Unpack the shop" tile on the phone go away. Before, they stayed until midnight, or until noon the next day.
- **Breakfast, lunch and kids' lunch shopping is on the unpack screen** (and Christmas dinner's too). Before, those items were counted but not shown, so it could never get to "all put away".
- **Items marked missing count as done.** The screen says "All put away (1 missing)", for example.

## 2.4.0 (December 2026)

### Cook now

- **A Cook now button** on tonight's card, and on the phone's home screen. Tap it when you start cooking: cook mode opens, tea time moves to now plus however long the dinner takes, and the "time to start tea" reminder is skipped.
- **The kitchen Echo says when it'll be ready,** for example "Tea's on. Chicken fajitas will be ready at about 6:05pm." Turn this off in **Settings → Cooking → Cook now: say when it'll be ready**.
- Tonight's card then shows "Started 5:20pm, ready about 6:05pm", with **Undo** if you tapped it by mistake. The button becomes **Back to cooking**.
- On delivery day, before the shopping's due, it asks first.

### When you change the delivery slot in the Tesco app

- **The bot notices.** Once you've checked out, it reads your order from Tesco every 3 hours (7am to 10pm, until the delivery has been), as well as at the usual order checks. It only reads the order and never changes it.
- **This week follows the new slot:** the delivery time, the "delivery in 30 minutes" and "has it arrived?" reminders, the start-tea time on delivery night, the order checks and the use-by dates. Next week goes back to your usual slot.
- **Moved to a later day?** The dinners that would come before the shopping move on, in the order they were planned:
  - takeaway and eating-out nights stay where they are
  - quick nights (and the new delivery night) get a quick dinner if there is one
  - a leftovers night stays a night or two after its double batch
  - kids' teas stay on their nights
  - nights before the delivery become **Cupboard tea**, with **What can I make?**
  - if there are more dinners than nights left, the ones that keep best become **spare dinners**. The shopping still comes, so cook them on another night or freeze them.
  - recipes are rewritten where a dinner now has different eaters
- **Moved back?** Everything goes back to where it was.
- You get a notification ("Tesco delivery moved: now Tuesday 8 Dec, 7pm–8pm…"), the week shows a note, and the status checks at the top of Settings show it. Turn it off in **Settings → Household → Follow slot changes**.
- The bot can only see the slot once you've checked out. A slot changed before checkout is picked up when the order is placed.

### Fixes

- Moving a dinner that has a kids' tea to another night now moves the kids' tea's shopping with it too.

## 2.3.0 (December 2026)

### Settings made easier

- **Folding sections:** each section of Settings folds shut, with a one-line summary beside its name (for example "Food £90 · snacks £30 · monthly £520"), so you can see how things are set without scrolling through everything. Tap a section to open it. Each screen remembers which ones you leave open, and **Open all** opens the lot.
- **Search:** type "budget", "kids" or "reminder" at the top to see only the settings that match, including words in their help.
- **What does this do?** Most settings have a small **i**. Tap it for a plain-English explanation, an example where it helps, and when it takes effect: straight away, from the next plan, or from the next basket update.
- **Status at the top:** checks on the Tesco (or Sainsbury's) sign-in, the AI, this week's plan, the order check, backups and phone notifications. Anything that needs a look comes first, with a button that takes you to the fix. The ones that are fine fold away.
- **Getting set up:** for new testers, a short checklist of what to set first (who eats each night, the delivery slot, the budget, the AI key, the shop sign-in, notifications), ticked off as each is done. Hide it any time.
- **A Kids section:** the children's names, kids' tea, kids' lunch and kids' night now sit together, out of Household.

## 2.2.0 (December 2026)

### Kids' lunch

- **An easy lunch for the children on the days you pick** (Saturday and Sunday to start with), with nothing planned for the adults. Turn it on in **Settings → Household → Kids' lunch**.
- **A different one each day, changed every week,** from: beans on toast, cheese toasties, spaghetti hoops on toast, tomato soup and crusty rolls, chicken sandwiches with cucumber sticks, cheese and tomato pizza bagels, fish finger sandwiches, jacket potato with beans and cheese, and cheese, crackers and grapes. None of them are pork. Untick any the children don't like, or add your own.
- **Paid from the lunch budget** (Settings → Breakfast & lunch, £25 a week to start), on top of the food budget, and shown with breakfast and lunch on the receipt. If the family lunches are on too, they're planned for the adults only on kids' lunch days.
- **On the page:** a "Kids' lunch" tile on tonight's card (tap it for the shopping), "Kids' lunch: …" in the week, and this week's kids' lunches on the Kids tab.

### Add the kids' meals to this week

- Turned on kids' tea or kids' lunch after Sunday's plan? **Settings → Household → This week → Add to this week** puts them on the days left without changing the dinners, and tops up the basket. The kids' tea nights' recipes are rewritten for the adults. It's refused once the order is placed.

### Fixes

- A cupboard item like "pasta" no longer counts as pasta sauce (or "rice" as rice noodles), so those get bought.

## 2.1.0 (December 2026)

### Kids' tea

- **On the nights you choose (Friday to Sunday to start with), the children have their own easy tea** (chicken nuggets, fish fingers, chicken dippers, pizza and so on) and the planned dinner is just for the adults. Turn it on in **Settings → Household → Kids' tea**.
- **A different kids' tea each night, changed every week,** from a list of favourites: nuggets with smiley faces and beans, fish fingers with chips and peas, chicken dippers with potato waffles, cheese and tomato pizza with garlic bread, chicken burgers, turkey dinosaurs, chicken sausages with mash, cheesy tomato pasta, and chicken goujons with wedges. None of them are pork. Untick any the children don't like, or add your own (a name and what to buy).
- **Bought with that night's shopping, inside the food budget.** The planner leaves room for it, and packs are shared across nights (one bag of smiley faces or a 4-pack of beans can do two teas). "Never use" foods, allergies and diets still apply.
- **The adults' dinner on those nights** is planned, costed and written up for the adults only, and the AI is told to make it a proper grown-up dinner.
- **On the page:** tonight's card shows "Kids' tea: …" with its own shopping list, the week marks those nights, cook mode lists it, and the Kids tab shows this week's kids' teas. Swaps, a full menu swap and a re-plan for real prices all keep each night's kids' tea.
- **Kids' night still wins:** if the children picked a dinner for kids' night on one of those nights, everyone eats their pick that night instead.
- The order check covers the kids' tea shopping too.

## 2.0.1 (December 2026)

### The order check: everything each dinner needs, really in the basket

- **Must-haves:** tacos get taco shells and seasoning, fajitas wraps and seasoning, a curry rice or naan, bolognese pasta, burgers buns, jacket potatoes potatoes, and so on (about 30 kinds of dinner). If the AI leaves one out, the bot adds it before anything is bought. Things in the cupboard and the weekly staples count, so nothing is bought twice.
- **The recipe steps are checked too:** "heat the taco shells", "serve with rice" or "add seasoning" with nothing on the list to match gets fixed the same way.
- **AI double-check:** after each menu is planned, the AI reads every recipe against its shopping list and adds anything else missing (salsa for "tacos with salsa", say). Allergies, diets, "never use" foods, snacks and drinks are still kept out, and the house is assumed to have oil, salt and pepper. It can be turned off in Settings → Shopping.
- **Basket proof:** after every basket fill, the bot reads your Tesco (or Sainsbury's) basket back and checks every product is really there, by product number. Anything missing is tried once more. Anything Tesco marks as not available for your slot is swapped for the next good match. Anything still missing is shown as "not added".
- **Order check card** on the Basket tab: green when every dinner has what it needs, red with each missing thing, its dinner and why. **Add it to the basket** puts the must-haves on and fills the basket again. **Check the basket again** reads the real basket at any time (it only looks).
- **Told straight away:** a phone notification and the Home Assistant message say what's missing after Sunday's run, a swap or a new menu. The "basket not checked out" reminder the night before delivery checks the real basket first and says whether everything's in.
- **Fix:** a dinner named after its meat or fish ("Chicken fajitas") with none on the list is now sent back to the AI.

## 2.0.0 (December 2026)

Version 2: everything below, from the household on the page to the Christmas planner, plus a full menu swap.

### Swap the whole menu

- **Don't fancy any of it?** **Swap the whole menu** (under the week, or from a dinner's Swap) replaces every dinner from today on with a completely new menu, and updates the basket.
- **None of the swapped-out dinners come back that week.** That goes for single swaps too: a dinner you've swapped out stays out for the rest of the week. They can turn up again in a later week.
- What's already been eaten, nights off, and breakfast and lunch stay as they are.

### One of each kind of dinner a week

- **Every plan now has at most one of each kind of dish**: never two stir fries, two curries, two pasta bakes, two pies, two burger nights or two roasts in the same week. The bot sends back any menu that breaks this.
- This applies to Sunday's plan, single swaps and the full menu swap. If the AI keeps getting it wrong, the bot stops insisting rather than lose the week.

### Household setup on the page (Settings → Household)

- **No more editing config.json for the household.** These are now on the page:
  - who eats each night (adults, children and toddlers, day by day)
  - the delivery slot
  - quick nights
  - the weekly staples (with a rough price each)
  - "never use" foods
  - the children's first names
- **Quick choices:** Just me, Couple, Family of 4, or "Same every day as Monday".
- Whatever you set here takes over from config.json. Anything you haven't changed still comes from config.json.

### Cooking for one

- **Just me** sets one adult for every day.
- The planner then picks small packs and dishes that scale down. It makes some dinners twice the size on purpose (one for later or the freezer), and shares packs across the week. Breakfast and lunch do the same.
- The page suggests a food budget of about £40–£50 for one person. The food budget slider now goes down to £40.

### Daily calories and 5 a day

- **Tonight's card** shows the whole day for an adult (breakfast, lunch and dinner) as "Today ~1,470 kcal", plus how many of the 5 a day the meals give. Tap either one for the breakdown against the 2,000 kcal adult guide.
- **The week** shows each day's total when breakfast or lunch is planned. The phone's week nutrition adds a whole-day line.
- These are estimates from the recipes. Snacks and drinks aren't counted.

### Monthly spending (History)

- **This month so far**, what the month is on track for, and the budget, with a bar chart of the last 6 months.
- **Breakdown:** food, snacks, essentials, breakfast and lunch, offer savings, and the cost per dinner.
- **Set a monthly budget** in Settings → Budget, or leave it blank and it's worked out from the weekly budgets.

### Nightly backup (Settings → Move or back up)

- **Every night** (03:30 to start), the bot copies its history, settings, config.json and the shop sign-ins into a backups folder. It keeps the last 14, and you can change that.
- **Back up now** makes one straight away.
- **The backups folder needs one new line** in docker-compose.yml: `- ./backups:/app/backups`. To keep the backups on a NAS, point that line at the NAS folder instead.
- A saved Tesco password is never included. The backups do hold the shop sign-ins, so keep that folder private.
- Inside the Home Assistant app this is switched off, because Home Assistant's own backups already include the app.

### Essentials by voice

- **"Alexa, add bin bags"** (one Alexa routine for each Essentials button), or with Home Assistant's Assist, **"add bin bags to the shopping"**.
- Something new gets its own button under Other, with the shop's first match picked for you. You can change the product on the kitchen page.
- **Settings → Voice → Voice add scripts** makes the Home Assistant package for your buttons, ready to download or copy.

### Cook once, eat twice (Settings → Cooking)

- **One dinner a week becomes a double batch** of something that keeps and reheats well, such as chilli, curry, bolognese or a stew.
- **The extra goes to either:**
  - **a second tea** a night or two later, with nothing to buy that night; or
  - **the next day's lunch**, if lunches are planned.
- **Tonight's card and the week** show "Double batch" and "Leftovers". The leftovers night shows how to reheat safely.
- Swapping the double batch keeps the leftovers night in step. Moving a dinner can't put the leftovers before the night they're cooked.

### Use-by tracker

- **After the delivery**, the fresh things (chicken, mince, fish, salad and so on) get an estimated use-by date. The dates come from Unpack, or from the delivery slot once it has passed.
- **If something won't last until its dinner**, a "Use it up" card on Home offers to swap the two days (or says to freeze it).
- **The evening before something runs out**, a phone notification says so (at the defrost reminder's time).
- **Cupboard** lists every date, with Used and Frozen buttons.
- The planner now puts fresh fish and mince early in the week. Switch all of this off in Settings → Shopping checks → Use-by nudges.

### What can I make right now?

- **On tonight's card or in Cupboard:** take a photo of the open fridge, or just use the Cupboard and Freezer lists. You get three dinners for tonight with **nothing to buy**.
- **Pick one** and it gets a full recipe in cook mode.

### Saved recipes (History)

- **Import a recipe** from a link to a recipe page, or a photo of a cookbook page.
- **Plan it** asks the planner for it next week, and the recipe writer then follows your version. **Cook it** opens it in cook mode now.
- Links are fetched safely: only normal public web pages, never anything on your home network.

### Kids tab

- **Kids' night:** the children pick next week's dinner for kids' night (Friday to start) from picture cards. They take turns when you've added their names.
- **Sticker charts:** one per child for "tried something new", with a trophy every 10 stickers.
- The children's names stay on the bot and are never sent to the AI.

### Tesco vs Sainsbury's price check

- **After Sunday's shop is planned**, the same basket is priced at the other shop, using its search (no sign-in needed for Sainsbury's).
- **History shows** which shop is cheaper and the biggest differences, and a phone notification says it too.
- **It only tells you.** Nothing is switched or bought. Switch it off in Settings → Shopping checks.
- If you shop at Sainsbury's, the comparison with Tesco needs the bot to be signed in to Tesco.

### Christmas dinner planner (Next week → Christmas dinner)

- **Say who's coming, when you want to eat, and the main and dessert you fancy.** The planner writes:
  - the menu with amounts
  - a timeline worked back from the eating time, for the oven, air fryer and hob you have
  - the jobs for the day before
  - the shopping
- **The shopping can go into two weeks' shops:** long-life things earlier, and fresh things a day or two before. It sits outside the weekly budget.
- **No dinner is planned for Christmas Day itself.**
- **On the day**, Home shows the next step, and the kitchen Echo reads out each step when it's due. The evening before, a notification lists the jobs for that night.

### Smaller changes

- The tab bar fits one row on the kitchen screen again.
- Version 2.0.0 everywhere, including the Home Assistant app.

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

## 1.1.0 (December 2026)

Version numbers now start at 1: this release follows 0.11.0 and includes everything in it.

### Diet (Settings → Diet)

- 17 diets for the whole house: clean eating, keto, low carb, coeliac (gluten free), vegetarian, vegan, pescatarian, halal, kosher style, dairy free, high protein, low calorie, low fat, low sugar, Mediterranean, paleo and low FODMAP. Pick as many as you need.
- The planner and the recipes follow each diet's rules. A plan or recipe that breaks them is sent back (meat in a vegetarian week, rice in a keto dinner, pork or wine for halal, meat with dairy for kosher style). Keto, low carb, low calorie, low fat, low sugar and high protein also check each recipe's own nutrition estimate.
- Products that break the diet aren't picked. Halal meat must say halal. Vegetarian, vegan, pescatarian, halal, kosher style, coeliac, dairy free and low FODMAP also apply to snacks and deals; vegetarian houses get meat-free deals.
- The week shows the diet next to the allergies.

### Spice (Settings → Spice)

- No spice, Mild, Medium, Hot or Extra hot for the grown-ups. The plan and every recipe follow it (theme nights too), and when children are eating, the recipe keeps a mild portion back for them. Not set means the AI decides, as before.

### Pictures of the key steps

- Each recipe names its 3 or 4 key steps, and an AI picture of each is made in the background by the same company as the dinner pictures. They show with those steps in cook mode, and a camera marks them in the step list.
- A step keeps its picture while its wording stays the same. About 25 a week, roughly 15p on low quality. Settings → Dinner pictures → **Pictures of the key steps** switches them off.

## 0.11.0 (December 2026)

### Sainsbury's (beta)

- **Choose your shop:** `"shop": "sainsburys"` in `config.json` fills a Sainsbury's basket instead of a Tesco one. Tesco stays the default.
- Uses [pysainsburys](https://github.com/pantherale0/pysainsburys) 1.0.4 (unofficial, Apache-2.0), in its own small Python environment inside the container.
- **Sign in by hand:** `docker exec -it grocery-bot sh /app/sainsburys-signin.sh` gives a link to Sainsbury's own sign-in page; you paste back the address it ends on. The password sign-in in pysainsburys isn't used. The sign-in is kept in the `sainsburys` folder, readable only by the bot.
- **Prices:** Nectar Prices count like Clubcard Prices, and Sainsbury's multibuys ("Any 3 for £5", "3 for 2", "Buy 1 get 1 free") work too, including mix-and-match across products (Sainsbury's offers have a real id).
- **Staples:** Tesco numbers are kept for Tesco; at Sainsbury's each staple is found by name, or pinned with `"sainsburys_sku"`.
- **Essentials and carried items** picked at one shop aren't sent to the other. The app asks you to choose the Sainsbury's product.
- The Saturday sign-in check, the receipt links ("Open in Sainsbury's"), product pictures, order number and total all work. Reading substitutions and missing items from a Sainsbury's order comes next.

### Everywhere

- The app, phone notifications, recipes and the AI's instructions name the shop in use, with Clubcard or Nectar to match. Settings shows the shop and its sign-in command.
- Home Assistant results now include `shop` ("Tesco" or "Sainsbury's"), ready for its messages.

## 0.10.2 (December 2026)

- **Dinner pictures from more companies:** Settings → Dinner pictures → **Made by** offers:
  - **Automatic** (the default): uses the AI company you already have a key for
  - **OpenAI**
  - **Google Gemini**: Google's image model, with a `GEMINI_API_KEY`
  - **OpenRouter**: an image model on OpenRouter, so the same key people use for Claude can make pictures
  - **a local picture server**: anything with an OpenAI-style images API, at the local AI address
- Claude can't make pictures itself; through OpenRouter, the same key can.
- Each company remembers its own picture model. Settings explains what's missing if no company can make pictures.

## 0.10.1 (December 2026)

- Offers now match Tesco's real wording:
  - tiered multibuys such as "2 for £3.25 or 3 for £4.50" pick the cheapest mix
  - "£1.75 Save 25% Clubcard Price" style prices count (they were missed before)
  - mix-and-match offers across different products ("Any 2 for £2 - Selected Drinks 2 Litre") are matched on their wording, because Tesco's offers have no id
- Allergens in plural product names (e.g. "Mini Cheddars") are caught.

## 0.10.0 (December 2026)

### Dinner pictures

- An AI picture of every dinner (OpenAI image model, `gpt-image-2` by default). It shows behind tonight's card, on the week list, in the recipe, and in Home Assistant.
- A dinner keeps its picture when it comes round again. **New picture** on a recipe makes another one.
- Settings → Dinner pictures: on or off, quality (low is about half a penny a picture) and model.

### Nutrition

- Every recipe has nutrition for one adult portion: calories, protein, carbs, sugars, fat, saturates, fibre and salt. These are estimates from the recipe.
- Front-of-pack traffic lights (fat, saturates, sugar, salt), using the Food Standards Agency thresholds.
- The week's dinners per adult and per child, against the UK reference intakes, on Week (phone) and History, plus a chart over the weeks.
- Recipes written before this update get their nutrition filled in automatically.

### Allergies

- Settings → Allergies: the 14 UK allergens plus your own words, for the whole house.
- The planner and recipe writer must leave them out, and are made to try again if one slips through. Products, deals and snacks whose names mention them are never picked.
- Dinners that contain one get a red dot and a "swap it" warning. Basket items that name one get a "check label" tag. Recipes list their allergens and the labels worth checking.

### More Tesco offers

- Multibuys and other offers are now used, not just Clubcard Prices: "Any 3 for £5", "3 for 2", "Buy 1 get 1 free", including mix-and-match across different products.
- "Offer savings" replaces "Clubcard savings".

### Also

- The version number shows at the bottom of the app and the kitchen screen.
- Home Assistant: a nutrition sensor, the dinner picture on `sensor.tea_tonight`, the picture in the 4pm notification, and a dashboard card (`home-assistant/dashboard-card.yaml`).
- Settings → AI's **In use now** card also shows the last nutrition and picture jobs.

## 0.9.1 (December 2026)

- Ready for a public repository:
  - a clearer "unofficial, at your own risk" note
  - an MIT licence and a security policy
  - simpler download steps (`git clone`, no GitHub sign-in needed)
- Issue forms remind you that issues are public.

## 0.9.0 (test release, December 2026)

The first test release.

### Weekly shop

- Plans 7 dinners (Monday to Sunday) to fit your household, budget, dislikes and quick-dinner nights. It puts Clubcard deals first and avoids repeating recent weeks.
- Fills the Tesco basket with real products and prices, and re-plans if the week goes over budget.
- Writes step-by-step recipes with timers.
- **It never pays.** You check out yourself.

### Who's eating and theme nights

- Mark takeaway or out nights (one-off or every week). Nothing is bought for them.
- Add guests for a night, or change who's eating.
- Theme nights: Indian, Mexican, Italian, Chinese, Thai, Japanese, Greek, Caribbean, American diner, British classics and Fakeaway. Medium spice, with a mild option for children, and sides within the budget.

### Saving money

- **Waste check:** takes out doubles, things already in the basket or cupboard, and long-lasting things bought recently. Caps drinks (default 1 a week). **Put it back** undoes it.
- **Price watch:** price rises and offers on things you buy often, plus a monthly summary.

### Kitchen and phone

- A kitchen page for a tablet or Echo Show: tonight's tea, the week, cook mode, timers and the receipt.
- A phone app (Add to Home Screen) with Home, Week, Receipt, Essentials and More, a welcome tour, and a splash screen.
- Cook mode with timers and a "time to start tea" reminder.
- Unpack mode on delivery day. Missing items go onto next week's shop.
- Substitutions: when Tesco substitutes an ingredient, the recipe is rewritten.
- Cupboard list, with cupboard photos read by AI.
- Votes, requests, ratings (including the kids' faces), a spending history and a photo cookbook.
- Light, dark and auto themes.

### Checks

- A Saturday Tesco sign-in check, so you can sign in again before Sunday's run.
- Order checks after checkout and on delivery day.

### AI choice (beta)

- OpenAI (default), Google Gemini, OpenRouter, or a local AI (Ollama or LM Studio).
- Choose the company and model in Settings → AI. Keys stay in `.env`.
- An **In use now** card shows the AI and model in use, whether it's ready, and which model last did each job (dinner plan, recipes, cupboard photo, test).

### Optional Home Assistant and Echo

- "Basket ready" with a Skip button, the Meals calendar, and the tea-tonight alert.
- On an Echo Show: speech, timers and the kitchen page.
