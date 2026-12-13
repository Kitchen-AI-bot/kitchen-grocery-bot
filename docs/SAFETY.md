# Safety and privacy

Please read this before you set the bot up.

## What stays on your computer

These things live only in the bot's folder on your bot computer:

- **`.env`:** your AI key(s), the run token and the Home Assistant address.
- **`config.json`:** your household, budget, delivery slot and staples.
- **`data/`:**
  - plans, recipes, receipts and spending history
  - ratings, photos and cupboard lists
  - phone notification details
- **`basketeer/`:** the Tesco sign-in (browser cookies). Treat this folder like a password.
- **`sainsburys/`:** the Sainsbury's sign-in, if you shop there. Treat this folder like a password too.
- **`backups/`:** the nightly backups (Settings → Move or back up). They hold the shop sign-ins (never a saved Tesco password), so treat this folder like a password too. If you point it at a NAS, make sure only you can open that share.
- **The children's first names** (Settings → Household), used for kids' night and the sticker charts. They're never sent to the AI.

None of it is sent to the developer or to anyone else. The repository's `.gitignore` stops these files from being uploaded to GitHub by mistake.

**In the Home Assistant app**, the same things live in the app's own storage instead (and `config.json` in its config folder). Your keys are in the app's Configuration tab. Home Assistant backups include all of it, sign-ins too. Keep backups encrypted (the default) and never share one. **Download a backup** in Settings leaves the sign-ins out. A backup's **Import** only accepts the bot's own folders, and drops any links.

## What goes to the AI company

To plan dinners and write recipes, the bot sends the AI company you chose:

- The number of adults and children each night, the budget, quick-dinner nights and the delivery day.
- **Dislikes, `family_notes` and `dietary_notes` from `config.json`:** these are sent as written. So don't put names, health details or anything else you'd rather keep private in them. "No mushrooms", "one child is vegetarian" and "mild spice" are all fine.
- Recent dinners, ratings and requests, so it doesn't repeat itself.
- The current Clubcard (or Nectar) deals and the products in your basket.
- **Cupboard and freezer photos,** when you use that feature. Take photos of the cupboard or freezer only, with no people, letters or screens in shot. For freezer ideas, the freezer list (just the food names) is sent too.
- **For breakfast and lunch** (when switched on): who's eating each day, the breakfast and lunch budgets, and the styles you picked.
- **Whether you cook with an oven, an air fryer or both.**
- **Your allergy list, diet and spice level,** so the plans and recipes follow them.
- **For step pictures:** each key step's description and the dinner's name.
- **For dinner pictures:** each dinner's name and main ingredients go to whichever company makes the pictures (Settings → Dinner pictures). Nothing else is sent.
- **For "What can I make right now?":** the fridge photo (if you take one) and the cupboard and freezer lists. Take the photo of the inside of the fridge only.
- **For saved recipes:** the recipe photo, or the text of a recipe page when the page doesn't have recipe data the bot can read itself.
- **For the Christmas dinner planner:** how many adults and children, the date, time, menu choices and your notes.

The bot never sends the AI your Tesco or Sainsbury's sign-in, your address, your phone details or your key for another company. Each AI company has its own privacy terms. With OpenAI, Gemini and OpenRouter, API requests aren't used for training by default, but check their current terms. A **local AI** sends nothing off your network at all.

## Allergies

The allergy setting is a **helper, not a guarantee**:

- **How it works:** it keeps the allergens out of the AI's plans and recipes, rejects anything that slips through, and won't pick products whose names mention them.
- **What it can't see:** it only reads product names, not the shop's ingredient lists. A product can contain an allergen without saying so in its name (crisps with milk powder, sauces with mustard, "may contain" warnings).
- **What you must do:** always check the label of everything before it's eaten, as you would with any shop. If an allergy is severe, don't rely on the bot.

The **diet** setting works the same way: it guides the AI and checks product names, but it can't read ingredient lists or certify anything (halal, kosher or gluten free). Check labels as you normally would.

The nutrition figures are estimates from the recipes, for everyday interest. They aren't medical or dietary advice.

**Breakfast and lunch** follow the same allergy and diet rules as dinners, with the same limits: the bot checks product names and the AI's plan, not ingredient lists.

**Carb counting** works the same way. The carbs and 10g carb portions are AI estimates from each recipe, and real portions, brands and cooking change them. Don't use them to work out insulin doses. Weigh, check labels, and follow your diabetes team's advice.

## Tesco

- **This is not a Tesco product,** and it isn't endorsed by Tesco. It uses [basketeer](https://www.npmjs.com/package/basketeer), an unofficial tool.
- Tesco's terms may not allow automated use of your account. You use it at your own risk, and Tesco could block or change things at any time.
- **You sign in by hand,** in a browser window on your own screen (setup guide, step 6). The bot never asks for, stores or types your password. Don't try to automate the sign-in.
- **It never checks out or pays.** It only fills the basket. Always look over the basket before you check out.
- **After you check out, it reads your order** (at the order checks, and every 3 hours until the delivery) to spot swaps, missing items and a changed delivery slot. It only reads. It never changes, amends or cancels an order. Turn off the slot part in Settings → Household → Follow slot changes.
- If you stop testing, follow "Remove everything" in the setup guide, step 11. Changing your Tesco password then signs the bot out for good.

## Sainsbury's (beta)

- **This is not a Sainsbury's product,** and it isn't endorsed by Sainsbury's. It uses [pysainsburys](https://github.com/pantherale0/pysainsburys), an unofficial tool (Apache-2.0 licence).
- Sainsbury's terms may not allow automated use of your account. You use it at your own risk, and Sainsbury's could block or change things at any time.
- **You sign in by hand,** on Sainsbury's own page in your own browser (setup guide, step 6). The bot only gets the one-time address the page ends on. It never asks for, stores or types your password. pysainsburys has a password sign-in too, but the bot doesn't use it, and please don't add it.
- **It never checks out or pays.** It only fills the basket.
- If you stop testing, delete the `sainsburys` folder. Changing your Sainsbury's password then signs the bot out for good.

## Keep it on your home network

- **Ports:** don't forward port **8787** (the kitchen page) or **5900** (screen sharing) on your router. The kitchen page has no password: anyone who can reach it can see your plans and change next week's dinners.
- **Kitchen actions:** these only work from home network addresses. The weekly run and Skip need the run token as well.
- **Screen sharing (port 5900):** only runs while you're signing in to Tesco (setup guide, step 6). It stops afterwards.
- **Away from home:** use a VPN such as Tailscale or WireGuard, not port forwarding.
- **Recipe links:** when you import a recipe from a link, the bot only fetches normal public web pages (http or https, the usual ports). It refuses addresses on your home network or the bot's own computer, including links that redirect there, so a link can't be used to poke around your network. The bot fetches the page once, when you add it, and keeps only the recipe (name, ingredients, method, servings, time, nutrition and the picture's address). The search buttons on the Recipes tab open the recipe sites in your own browser: the bot doesn't search or browse them.
- **The price check** only searches the other shop for prices. It never changes your basket or switches shop.

## Your AI key

- **Set a monthly spending limit** on your AI account (on OpenAI, it's under Billing). A normal week costs pennies.
- **Never paste your key** into an issue, a chat or a screenshot.
- **If a key leaks:** delete it on the AI company's website, make a new one, put it in `.env`, then run `docker compose up -d`.

## Reporting problems safely

**GitHub issues are public:** anyone on the internet can read them. When you share logs or screenshots, blank out:

- your email, address and postcode
- your AI key and run token
- your home network addresses, if you'd rather keep them private
- anything from the `basketeer` or `sainsburys` folders (never share these)

`docker logs` output doesn't contain your keys or Tesco password. Still give it a quick read before you post it.

Found a security problem? Please report it privately, as [SECURITY.md](../SECURITY.md) explains.
