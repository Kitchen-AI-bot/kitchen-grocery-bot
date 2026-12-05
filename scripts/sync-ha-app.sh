#!/bin/bash
# sync-ha-app.sh - copies the bot's code into the Home Assistant app folder (kitchen_grocery_bot/bot),
# so the app and the Docker version stay the same. Run it from the repository folder after changing
# any code, before check-before-push.sh:   bash scripts/sync-ha-app.sh
cd "$(dirname "$0")/.." || exit 1
dest=kitchen_grocery_bot/bot
rm -rf "$dest" && mkdir -p "$dest"
cp package.json package-lock.json *.mjs sainsburys.py tesco-signin.sh sainsburys-signin.sh config.example.json LICENSE "$dest"/
cp -r public "$dest"/public
v=$(sed -n 's/.*VERSION = "\(.*\)".*/\1/p' version.mjs)
sed -i "s/^version: .*/version: \"$v\"/" kitchen_grocery_bot/config.yaml
echo "Copied the bot (version $v) into $dest and set the app's version to $v"
