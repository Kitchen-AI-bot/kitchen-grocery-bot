FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
RUN npx playwright install --with-deps chrome
# xvfb = virtual screen for Chrome; procps = pgrep; x11vnc = view the screen for a by-hand Tesco sign-in
RUN apt-get update && apt-get install -y --no-install-recommends xvfb xauth procps x11vnc && rm -rf /var/lib/apt/lists/*
# Sainsbury's (only used when config.json has "shop": "sainsburys"): pysainsburys in its own Python environment
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv && rm -rf /var/lib/apt/lists/* \
 && python3 -m venv /opt/sb && /opt/sb/bin/pip install --no-cache-dir pysainsburys==1.0.4
COPY *.mjs sainsburys.py tesco-signin.sh sainsburys-signin.sh ./
COPY public ./public
ENV TZ=Europe/London
ENV DISPLAY=:99
EXPOSE 8787
# clear a leftover screen lock from a previous run before starting the virtual screen
CMD rm -f /tmp/.X99-lock /tmp/.X11-unix/X99; Xvfb :99 -screen 0 1280x1024x24 -nolisten tcp & sleep 2 && exec node server.mjs
