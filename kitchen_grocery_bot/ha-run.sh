#!/bin/sh
# ha-run.sh - starts the Kitchen grocery bot as a Home Assistant app.
#  - The bot's history, settings and sign-ins live in the app's own storage (/data), so they're in
#    Home Assistant backups and survive updates.
#  - config.json (budget, people, delivery slot) lives in the app's config folder, which the File editor
#    or Studio Code Server app can open: /addon_configs/<id>_kitchen_grocery_bot/config.json
set -e
mkdir -p /data/bot-data /data/basketeer /data/sainsburys /root/.config
chmod 700 /data/basketeer /data/sainsburys

if [ ! -L /app/data ]; then rm -rf /app/data; ln -s /data/bot-data /app/data; fi
if [ ! -f /config/config.json ]; then
  cp /app/config.example.json /config/config.json
  echo "Made config.json in the app's config folder: change it with the File editor or Studio Code Server app, then restart the app"
fi
ln -sf /config/config.json /app/config.json
if [ ! -L /root/.basketeer ]; then rm -rf /root/.basketeer; ln -s /data/basketeer /root/.basketeer; fi
if [ ! -L /root/.config/pysainsburys ]; then rm -rf /root/.config/pysainsburys; ln -s /data/sainsburys /root/.config/pysainsburys; fi

eval "$(node /app/ha-options.mjs /data/options.json)"
if [ -n "$VNC_PASSWORD" ]; then
  if x11vnc -storepasswd "$VNC_PASSWORD" /data/basketeer/vncpass >/dev/null 2>&1; then
    chmod 600 /data/basketeer/vncpass; echo "Screen sharing password saved"
  else echo "Couldn't save the screen sharing password"; fi
fi
unset VNC_PASSWORD

echo "Kitchen grocery bot $(node -e 'import("/app/version.mjs").then(m => console.log(m.VERSION))') starting: shop $SHOP"
rm -f /tmp/.X99-lock /tmp/.X11-unix/X99
Xvfb :99 -screen 0 1280x1024x24 -nolisten tcp >/dev/null 2>&1 &
sleep 2
cd /app
exec node server.mjs
