#!/bin/sh
# tesco-signin.sh - lets you sign in to Tesco BY HAND for the bot.
#   docker exec -it grocery-bot sh /app/tesco-signin.sh password   (first time only: set a VNC password, max 8 characters)
#   docker exec -it grocery-bot sh /app/tesco-signin.sh login      (screen sharing on + basketeer's own sign-in window;
#        connect a VNC viewer to this computer's address, port 5900 (Mac: Finder > Cmd+K > vnc://ADDRESS),
#        sign in to Tesco in the window, then press Enter in the terminal; screen sharing turns off)
#   "start"/"stop" only open a plain Chrome window - use "login" to sign the bot in.
PASS=/root/.basketeer/vncpass
PROFILE=/root/.basketeer/chrome-profile
case "$1" in
  login)
    [ -f "$PASS" ] || { echo "Set a VNC password first: docker exec -it grocery-bot sh /app/tesco-signin.sh password"; exit 1; }
    pgrep Xvfb >/dev/null || { rm -f /tmp/.X99-lock /tmp/.X11-unix/X99; nohup Xvfb :99 -screen 0 1280x1024x24 >/dev/null 2>&1 & sleep 2; }
    pkill -f "user-data-dir=$PROFILE" 2>/dev/null; pkill -f x11vnc 2>/dev/null; sleep 1
    rm -f "$PROFILE/SingletonLock" "$PROFILE/SingletonSocket" "$PROFILE/SingletonCookie"
    nohup x11vnc -display :99 -rfbauth "$PASS" -forever -shared -rfbport 5900 >/tmp/x11vnc.log 2>&1 &
    sleep 2
    echo "Screen sharing is on: connect a VNC viewer to this computer's address, port 5900 (Mac: Finder > Cmd+K > vnc://ADDRESS; Windows: RealVNC Viewer)"
    cd /app && npx basketeer login
    rc=$?
    pkill -f x11vnc 2>/dev/null
    echo "screen sharing stopped"
    exit $rc ;;
  password)
    x11vnc -storepasswd "$PASS" ;;
  start)
    [ -f "$PASS" ] || { echo "Set a VNC password first: docker exec -it grocery-bot sh /app/tesco-signin.sh password"; exit 1; }
    pgrep Xvfb >/dev/null || { rm -f /tmp/.X99-lock /tmp/.X11-unix/X99; nohup Xvfb :99 -screen 0 1280x1024x24 >/dev/null 2>&1 & sleep 2; }
    pkill -f x11vnc 2>/dev/null; pkill -f "user-data-dir=$PROFILE" 2>/dev/null; sleep 1
    rm -f "$PROFILE/SingletonLock" "$PROFILE/SingletonSocket" "$PROFILE/SingletonCookie"
    nohup x11vnc -display :99 -rfbauth "$PASS" -forever -shared -rfbport 5900 >/tmp/x11vnc.log 2>&1 &
    nohup google-chrome --no-sandbox --user-data-dir="$PROFILE" --no-first-run --no-default-browser-check https://www.tesco.com/ >/tmp/chrome.log 2>&1 &
    sleep 3
    pgrep x11vnc >/dev/null && echo "screen sharing: on (VNC, port 5900)" || echo "screen sharing failed - see /tmp/x11vnc.log"
    pgrep -f "user-data-dir=$PROFILE" >/dev/null && echo "chrome: open on tesco.com" || echo "chrome failed - see /tmp/chrome.log" ;;
  stop)
    pkill -f "user-data-dir=$PROFILE" 2>/dev/null; sleep 2; pkill -f x11vnc 2>/dev/null
    echo "chrome and screen sharing stopped" ;;
  *)
    echo "usage: tesco-signin.sh password|start|stop"; exit 1 ;;
esac
