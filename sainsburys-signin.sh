#!/bin/sh
# sainsburys-signin.sh - sign the bot in to Sainsbury's BY HAND.
# Run it from the VM:  docker exec -it grocery-bot sh /app/sainsburys-signin.sh
# You open the link it shows in your own browser, sign in on Sainsbury's own page,
# then paste back the address the page ends on. The bot never sees or keeps your password.
PY=/opt/sb/bin/python
[ -x "$PY" ] || PY=python3
exec "$PY" /app/sainsburys.py signin
