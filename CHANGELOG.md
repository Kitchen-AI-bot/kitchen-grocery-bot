# Changes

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
