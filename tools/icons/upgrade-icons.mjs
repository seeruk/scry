import { execFileSync } from "node:child_process";

const key = process.env.PIXELARTICONS_LICENSE_KEY?.trim();
if (!key) {
    console.error("PIXELARTICONS_LICENSE_KEY is not set.");
    console.error('Run: PIXELARTICONS_LICENSE_KEY="your-key" npm run icons:upgrade');
    console.error('In Fish: env PIXELARTICONS_LICENSE_KEY="your-key" npm run icons:upgrade');
    process.exit(1);
}

execFileSync("npx", ["pixelarticons", "upgrade", `--key=${key}`], {
    stdio: "inherit",
    shell: process.platform === "win32",
});
