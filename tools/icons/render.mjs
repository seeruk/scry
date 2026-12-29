import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const symbolDir = dirname(createRequire(import.meta.url).resolve("pixelarticons/svg/clock.svg"));
const config = JSON.parse(readFileSync(resolve(scriptDir, "icons.json"), "utf8"));

const inner = readFileSync(resolve(symbolDir, `${config.symbol}.svg`), "utf8")
    .replace(/^[\s\S]*?<svg[^>]*>|<\/svg>\s*$/g, "")
    .replace(/\s(fill|stroke)="[^"]*"/g, "");

const unit = Math.max(1, Math.round((config.size * config.symbolScale) / 24));
const offset = (config.size - unit * 24) / 2;

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${config.size} ${config.size}">
    <rect width="${config.size}" height="${config.size}" rx="${config.radius}" fill="${config.colour}"/>
    <g transform="translate(${offset} ${offset}) scale(${unit})" fill="${config.symbolColour}" shape-rendering="crispEdges">${inner}</g>
  </svg>
`;

function writePng(relPath, width) {
    const out = resolve(scriptDir, relPath);
    mkdirSync(dirname(out), { recursive: true });
    const data = new Resvg(svg, { fitTo: { mode: "width", value: width } }).render().asPng();
    writeFileSync(out, data);
    console.log(`wrote ${out}`);
}

writePng(config.outputs.modIcon, config.size);
writePng(config.outputs.touchIcon, config.touchIconSize);

const faviconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="2 2 20 20">
    <g fill="${config.colour}">${inner}</g>
  </svg>
`;

const faviconOut = resolve(scriptDir, config.outputs.favicon);
mkdirSync(dirname(faviconOut), { recursive: true });
writeFileSync(faviconOut, faviconSvg, "utf8");
console.log(`wrote ${faviconOut}`);
