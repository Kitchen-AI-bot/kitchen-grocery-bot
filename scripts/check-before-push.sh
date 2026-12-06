#!/bin/bash
# check-before-push.sh - run from the repository folder before every "git push".
# Stops you sharing secrets or personal details by mistake. It checks for:
#   - files that must never be shared (.env, config.json, data/, basketeer/, sainsburys/, keys, backups)
#   - API keys and private keys
#   - Home Assistant device ids and webhook ids, Tailscale addresses, home network addresses
#   - email addresses
#   - anything listed in scripts/private-words.txt (your own list: names, addresses, IPs...
#     one per line; that file is in .gitignore so it is never shared itself)
# Usage:  bash scripts/check-before-push.sh
cd "$(dirname "$0")/.." || exit 1
fail=0
bad() { echo "  PROBLEM: $1"; fail=1; }
echo "Checking for files that must never be shared..."
for f in .env config.json data basketeer sainsburys backups push-keys.json push-subs.json session.json kitchen_grocery_bot/bot/config.json; do
  if git ls-files --error-unmatch "$f" >/dev/null 2>&1 || git ls-files "$f/" 2>/dev/null | grep -q .; then bad "$f is tracked by git (git rm --cached -r $f)"; fi
done
git ls-files 2>/dev/null | grep -Ei '\.(tgz|zip|bak|orig)$|tesco-creds|chrome-profile' | while read -r f; do echo "  PROBLEM: $f should not be shared"; done | grep -q . && fail=1
echo "Checking the Home Assistant app has the same code..."
if [ -d kitchen_grocery_bot/bot ]; then
  for f in package.json package-lock.json *.mjs sainsburys.py tesco-signin.sh sainsburys-signin.sh config.example.json; do
    cmp -s "$f" "kitchen_grocery_bot/bot/$f" || bad "kitchen_grocery_bot/bot/$f is different from $f (run: bash scripts/sync-ha-app.sh)"
  done
  diff -rq public kitchen_grocery_bot/bot/public >/dev/null 2>&1 || bad "kitchen_grocery_bot/bot/public is different from public (run: bash scripts/sync-ha-app.sh)"
  v=$(sed -n 's/.*VERSION = "\(.*\)".*/\1/p' version.mjs)
  grep -q "^version: \"$v\"" kitchen_grocery_bot/config.yaml || bad "kitchen_grocery_bot/config.yaml version isn't $v (run: bash scripts/sync-ha-app.sh)"
fi
echo "Checking file contents..."
files=$(git ls-files 2>/dev/null | grep -v -E '^package-lock\.json$|\.png$|\.jpe?g$' ; true)
[ -z "$files" ] && files=$(find . -type f -not -path './.git/*' -not -path './node_modules/*' -not -path './scripts/private-words.txt' -not -name package-lock.json -not -name '*.png' -not -name '*.jpg' | sed 's|^\./||')
scan() { # pattern, description
  local hits; hits=$(grep -nIE "$1" $files 2>/dev/null | grep -vE "$3" | head -5)
  [ -n "$hits" ] && { bad "$2:"; echo "$hits" | sed 's/^/      /'; }
}
scan 'sk-[A-Za-z0-9_-]{20,}' "an OpenAI-style API key" '^$'
scan '-----BEGIN [A-Z ]*PRIVATE KEY-----' "a private key" '^$'
scan 'ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}' "a GitHub token" '^$'
scan '\b[0-9a-f]{32}\b' "a 32-character id (Home Assistant device id?)" 'sha|integrity'
scan 'webhook/grocery-[0-9a-f]{8,}' "a real Home Assistant webhook id" '^$'
scan '\.ts\.net' "a Tailscale address" '^$'
scan '\b(10\.[0-9]+\.[0-9]+\.[0-9]+|172\.(1[6-9]|2[0-9]|3[01])\.[0-9]+\.[0-9]+|192\.168\.[0-9]+\.[0-9]+)\b' "a home network address (examples should use 192.168.1.x)" '192\.168\.1\.[0-9]+|172\.17\.0\.1|PRIVATE ='
scan '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}' "an email address" 'example\.com|noreply|users\.noreply\.github\.com|mailto:grocery-bot@'
if [ -f scripts/private-words.txt ]; then
  n=0
  # copes with files saved by Windows Notepad (CRLF line endings, a BOM, no newline after the last word)
  while IFS= read -r w || [ -n "$w" ]; do
    w=${w%$'\r'}; w=${w#$'\xEF\xBB\xBF'}
    w=$(printf '%s' "$w" | sed 's/^[[:space:]]*//; s/[[:space:]]*$//')
    [ -z "$w" ] && continue; case "$w" in \#*) continue;; esac
    n=$((n+1))
    hits=$(grep -nIiF -- "$w" $files 2>/dev/null | head -3)
    [ -n "$hits" ] && { bad "your private word \"$w\" appears:"; echo "$hits" | sed 's/^/      /'; }
  done < scripts/private-words.txt
  echo "  checked $n private words from scripts/private-words.txt"
else
  echo "  (tip: list your own names, addresses and IPs in scripts/private-words.txt so this checks for them too)"
fi
if [ $fail = 0 ]; then echo "All clear: nothing personal or secret found."; else echo; echo "Fix the problems above before pushing."; exit 1; fi
