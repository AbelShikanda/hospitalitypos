import qrcode from "qrcode-terminal";

const url = process.argv[2];

if (!url) {
  console.error("usage: lan-info.mjs <url>");
  process.exit(1);
}

console.log(`LAN access: ${url}`);
qrcode.generate(url, { small: true });
