# Security policy

## Reporting a problem

Please **don't** report security problems in a public issue. Report them privately instead:

1. Go to the repository's **Security** tab.
2. Click **Report a vulnerability**.

Only the maintainer sees the report. You'll get a reply as soon as possible. This is a hobby project, so please allow a few days.

Things worth reporting:

- a way to read or change someone's plans, basket or settings from **outside their home network**
- a way the bot could leak an AI key, the run token or the Tesco sign-in
- anything that would let the bot check out or pay

## How it's designed (not bugs)

- **The kitchen page has no password.** It's meant for your home network only:
  - its actions only work from home network (and Tailscale) addresses
  - the weekly run, Skip and order checks also need the run token

  Don't forward ports 8787 or 5900 to the internet.
- **Screen sharing (port 5900) has no password.** It only runs while you sign in to Tesco by hand, and it stops afterwards.
- **Keys and the Tesco sign-in stay on your computer.** Keys are kept in `.env` and the sign-in in `basketeer/`. Neither is ever shown in the app or sent anywhere except to the service it belongs to.

## Supported versions

Only the latest version gets fixes. Update with `git pull` and then `docker compose up -d --build`.
