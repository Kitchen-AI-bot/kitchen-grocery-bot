# Kitchen grocery bot (private test release)

A home assistant for the weekly food shop. Every week it:

1. **Plans 7 family dinners** with AI, fitted to your household, budget, dislikes and the current Tesco Clubcard deals.
2. **Fills your Tesco basket** with the real products and prices, within your budget.
3. **Writes a step-by-step recipe** for each dinner, with timers.
4. Shows it all on a **kitchen page** for a tablet or Echo Show, and a **phone app** you add to your Home Screen.

**It never pays.** It fills the basket and stops. You check out on Tesco yourself.

> This is a private test release for invited testers. Please don't share the code or this repository outside the test group.

![Kitchen screen](screenshots/kitchen-screen.png)

| Phone: Home | Cook mode | Who's eating | Welcome |
|---|---|---|---|
| ![](screenshots/phone-home.png) | ![](screenshots/phone-cook-mode.png) | ![](screenshots/phone-whos-eating.png) | ![](screenshots/phone-welcome.png) |

## What it can do

- **Weekly plan:** Monday to Sunday, portions for who's actually eating each night, quick dinners on busy nights, no repeats of recent weeks.
- **Budget:** real Tesco and Clubcard prices; it re-plans if the week goes over.
- **Who's eating:** mark takeaway or out nights (nothing is bought for them), add guests, and pick **theme nights** (Indian, Mexican, Italian, Chinese, Thai and more).
- **Cooking:** step-by-step cook mode with timers, a reminder when it's time to start, and recipes rewritten if Tesco substitutes an ingredient.
- **Saving money:**
  - Clubcard deals come first.
  - A **waste check** takes out doubles, things already in your cupboard and long-lasting things you bought recently.
  - A **price watch** spots price rises and offers.
- **Cupboard:** keep a list of what you've got, or **photograph a cupboard** and the AI lists it.
- **Delivery day:** unpack mode to tick things off. Anything missing goes on next week's shop.
- **Family:** votes and requests for next week's dinners, ratings (including the kids' faces), a spending history and a photo cookbook.
- **AI choice (beta):** OpenAI by default, or Google Gemini, OpenRouter (Claude and others) or a free local AI.
- **Optional extras:** Home Assistant notifications, the Meals calendar, and Echo Show speech and timers.

## What you need

- **A computer that stays on:** a mini PC, an old laptop, a NAS or a virtual machine running 64-bit Linux on an Intel or AMD processor. Raspberry Pi and other ARM computers aren't supported yet.
  - It needs about 4 GB of memory and 10 GB of disk space.
- **Docker** on that computer. The guide shows how to install it.
- **A Tesco account** with home delivery in your area.
- **An AI key:** OpenAI is the default. A week usually costs pennies; you can set a spending limit on your AI account.
- **Optional:** Home Assistant, an Echo Show, and the Home Assistant phone app.

## Get started

1. **[Setup guide](docs/SETUP.md):** from nothing to your first basket, step by step.
2. **[Home Assistant and Echo](docs/HOME-ASSISTANT.md):** optional extras.
3. **[Testing](docs/TESTING.md):** what to try, and how to report problems.
4. **[Safety and privacy](docs/SAFETY.md):** please read before you start.
5. **[Changes](CHANGELOG.md):** what's in this release.

## Important

- **Not affiliated with Tesco.** It uses [basketeer](https://www.npmjs.com/package/basketeer), an unofficial third-party tool, to work with your Tesco account. Tesco can change its website at any time and break it. Automating your account may not be allowed by Tesco's terms, so you use it at your own risk.
- **You sign in to Tesco by hand,** in a browser window you control. The bot never stores or types your Tesco password.
- **Your data stays on your computer:** your plans, history, sign-in and keys. The AI company sees the dinner-planning requests (see [Safety and privacy](docs/SAFETY.md)).
- **Keep it on your home network.** Don't open ports 8787 or 5900 to the internet.
