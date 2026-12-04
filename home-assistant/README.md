# Home Assistant files (optional)

See [docs/HOME-ASSISTANT.md](../docs/HOME-ASSISTANT.md) for the step-by-step setup.

- `packages/`: the two package files. They go in `/config/packages/` on your Home Assistant.
- `automations/`: the five automations. Paste each into Home Assistant with **Edit in YAML**.
- `configuration-snippets.yaml`: the bits that go in `configuration.yaml`.
- `dashboard-card.yaml`: an optional card for tonight's dinner, its picture, nutrition and the week.

Every file contains placeholders (`BOT_ADDRESS`, `YOUR_ECHO_DEVICE_ID`, `notify.mobile_app_YOUR_PHONE`, `grocery-CHANGE-ME-random-id`). Replace them with your own values before you use the files.
