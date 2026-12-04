FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
RUN npx playwright install --with-deps chrome
# xvfb = virtual screen for Chrome; procps = pgrep; x11vnc = view the screen for a by-hand Tesco sign-in
RUN apt-get update && apt-get install -y --no-install-recommends xvfb xauth procps x11vnc && rm -rf /var/lib/apt/lists/*
COPY *.mjs tesco-signin.sh ./
COPY public ./public
ENV TZ=Europe/London
ENV DISPLAY=:99
EXPOSE 8787
# clear a leftover screen lock from a previous run before starting the virtual screen
CMD rm -f /tmp/.X99-lock /tmp/.X11-unix/X99; Xvfb :99 -screen 0 1280x1024x24 -nolisten tcp & sleep 2 && exec node server.mjs
