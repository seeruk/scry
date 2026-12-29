# Scry Icon Tool

Renders Scry's connector mod icon (`connector/fabric/src/main/resources/assets/scry/icon.png`),
web touch icon (`service/web/src/page/touch-icon.png`), and favicon
(`service/web/src/page/icon.svg`) from [`icons.json`](icons.json) using `pixelarticons`.

```bash
npm install
npm run render
```

To use a Pro icon, upgrade `node_modules/pixelarticons` first:

```bash
PIXELARTICONS_LICENSE_KEY="your-key" npm run icons:upgrade
```

In Fish shell:

```fish
env PIXELARTICONS_LICENSE_KEY="your-key" npm run icons:upgrade
```

If `PIXELARTICONS_LICENSE_KEY` is already exported in your shell (for example in `~/.zshrc`, or `set -gx PIXELARTICONS_LICENSE_KEY "your-key"` in `~/.config/fish/config.fish`), just run `npm run icons:upgrade`.
