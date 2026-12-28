import { checkDemos } from "./lib/demo-assets.mjs";

const prefix = (process.env.BASE_PREFIX ?? "").replace(/\/+$/, "");
const entries = checkDemos(process.argv[2] ?? "_site", prefix);
console.log(`Verified scripts and styles for ${entries.length} demo entries`);
