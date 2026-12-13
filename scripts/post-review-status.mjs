#!/usr/bin/env node
// Posts the `claude-review` commit status for a commit that passed all three reviewers, so GitHub itself can require
// the review (review-gate.yml, the branch rules). Run by /review after it records a pass, and after a push of a
// commit that has one (the commit must be on GitHub before it can carry a status).
//   node post-review-status.mjs [<sha>]      default HEAD; reads the pass the review gate recorded
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
const git = (...a) => { const r = spawnSync("git", a, { encoding: "utf8" }); return r.status === 0 ? r.stdout.trim() : null; };
const sha = git("rev-parse", process.argv[2] || "HEAD");
const common = git("rev-parse", "--git-common-dir");
let passes = {};
try { passes = JSON.parse(readFileSync(join(common, "claude-review-pass.json"), "utf8")).passes || JSON.parse(readFileSync(join(common, "claude-review-pass.json"), "utf8")); } catch {}
if (!sha || !passes[sha]) { console.error(`${sha?.slice(0, 7)} has no recorded review pass: run /review first`); process.exit(1); }
const url = git("remote", "get-url", "origin") || "";
const m = url.match(/github\.com[:/]([^/]+\/[^/.]+)/);
if (!m) { console.error("origin is not a GitHub repository"); process.exit(2); }
const r = spawnSync("gh", ["api", "-X", "POST", `repos/${m[1]}/statuses/${sha}`, "-f", "state=success", "-f", "context=claude-review", "-f", "description=logic, security and UI reviewers passed"], { encoding: "utf8" });
if (r.status !== 0) { console.error(`could not post the status (is ${sha.slice(0, 7)} pushed, and is gh signed in as an account with write access to ${m[1]}?)\n${r.stderr}`); process.exit(1); }
console.log(`${m[1]}@${sha.slice(0, 7)}: claude-review = success`);
