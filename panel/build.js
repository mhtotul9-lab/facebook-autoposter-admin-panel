// Bundles the tiny Vercel Blob browser uploader into public/blob-client.js (runs automatically on Vercel).
const esbuild = require("esbuild");
esbuild.buildSync({
  stdin: { contents: 'import { upload } from "@vercel/blob/client"; window.BlobClient = { upload };', resolveDir: __dirname },
  bundle: true, minify: true, format: "iife", platform: "browser", outfile: "public/blob-client.js",
});
console.log("public/blob-client.js ready");
