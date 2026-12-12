import sharp from "sharp";
import { readFile, mkdir } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const logoBuffer = await readFile(path.join(root, "public/regieren-app-icon.svg"));

await mkdir(path.join(root, "public/icons"), { recursive: true });
for (const size of [180, 192, 512]) {
  const name = size === 180 ? "apple-touch-icon.png" : `icon-${size}.png`;
  await sharp(logoBuffer)
    .resize(size, size, { fit: "contain", background: { r: 5, g: 5, b: 5, alpha: 255 } })
    .png()
    .toFile(path.join(root, "public/icons", name));
}

const densities = [
  ["mdpi", 48, 108],
  ["hdpi", 72, 162],
  ["xhdpi", 96, 216],
  ["xxhdpi", 144, 324],
  ["xxxhdpi", 192, 432],
];

for (const [density, legacySize, adaptiveSize] of densities) {
  const dir = path.join(root, `android/app/src/main/res/mipmap-${density}`);
  await mkdir(dir, { recursive: true });

  await sharp(logoBuffer)
    .resize(legacySize, legacySize, { fit: "contain", background: { r: 5, g: 5, b: 5, alpha: 255 } })
    .png()
    .toFile(path.join(dir, "ic_launcher.png"));

  const roundLogo = await sharp(logoBuffer)
    .resize(legacySize, legacySize, { fit: "contain", background: { r: 5, g: 5, b: 5, alpha: 255 } })
    .png()
    .toBuffer();

  const circle = Buffer.from(`<svg width="${legacySize}" height="${legacySize}"><circle cx="${legacySize / 2}" cy="${legacySize / 2}" r="${legacySize / 2}" fill="#050505"/></svg>`);
  await sharp(circle)
    .composite([{ input: roundLogo, gravity: "center" }])
    .png()
    .toFile(path.join(dir, "ic_launcher_round.png"));

  await sharp(logoBuffer)
    .resize(adaptiveSize, adaptiveSize, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toFile(path.join(dir, "ic_launcher_foreground.png"));
}

console.log("Rendered new logo icons for web and Android.");
