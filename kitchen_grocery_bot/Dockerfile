# The Home Assistant app build. Home Assistant builds this on your machine when you install the app.
# The bot's code is in bot/ (a copy of the repository's main folder, kept the same by scripts/sync-ha-app.sh).
FROM node:24-bookworm-slim
WORKDIR /app
COPY bot/package.json bot/package-lock.json ./
RUN npm ci --omit=dev
RUN npx playwright install --with-deps chrome
# xvfb = virtual screen for Chrome; procps = pgrep; x11vnc = view the screen for a by-hand Tesco sign-in
RUN apt-get update && apt-get install -y --no-install-recommends xvfb xauth procps x11vnc && rm -rf /var/lib/apt/lists/*
# Sainsbury's (only used when the app's Shop option is sainsburys): pysainsburys in its own Python environment
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv && rm -rf /var/lib/apt/lists/* \
 && python3 -m venv /opt/sb && /opt/sb/bin/pip install --no-cache-dir pysainsburys==1.0.4
COPY bot/*.mjs bot/sainsburys.py bot/tesco-signin.sh bot/sainsburys-signin.sh bot/config.example.json ./
COPY bot/public ./public
COPY ha-run.sh ha-options.mjs ./
ENV TZ=Europe/London
ENV DISPLAY=:99
ENV HA_MODE=1
EXPOSE 8787
CMD ["sh", "/app/ha-run.sh"]
