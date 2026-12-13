#!/usr/bin/env node
// CI health for one repository over the last N days, from GitHub's own records: how long CI takes (median and p90,
// per workflow and per job), how often it is red, and which jobs are flaky (failed, then passed on the same commit
// with nothing changed). Writes Markdown to stdout, and to the job summary when run in Actions.
//   GH_TOKEN=... node ci-health.mjs <owner/repo> [--days 7] [--workflow ci.yml]
import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";

const [repo, ...rest] = process.argv.slice(2);
const opt = (k, d) => { const i = rest.indexOf(`--${k}`); return i < 0 ? d : rest[i + 1]; };
if (!repo) { console.error("usage: ci-health.mjs <owner/repo> [--days 7] [--workflow ci.yml]"); process.exit(2); }
const days = Number(opt("days", 7)), wf = opt("workflow", "");
const since = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
const api = (path) => {
  const r = spawnSync("gh", ["api", "--paginate", "--slurp", path], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 });
  if (r.status !== 0) { console.error(r.stderr); process.exit(1); }
  return JSON.parse(r.stdout);
};
const base = wf ? `repos/${repo}/actions/workflows/${wf}/runs` : `repos/${repo}/actions/runs`;
const runs = api(`${base}?per_page=100&created=>=${since}`).flatMap((p) => p.workflow_runs);
const mins = (a, b) => (Date.parse(b) - Date.parse(a)) / 60000;
const q = (xs, p) => { const s = [...xs].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN; };
const f = (x) => (Number.isFinite(x) ? x.toFixed(1) : "-");

const out = [`# CI health: ${repo}, last ${days} days (since ${since})`, ""];
const byWf = {};
for (const r of runs) (byWf[r.name] ||= []).push(r);
out.push("| Workflow | Runs | Green | Red | Cancelled | Median min | p90 min | Re-run |", "|---|---|---|---|---|---|---|---|");
for (const [name, rs] of Object.entries(byWf)) {
  const done = rs.filter((r) => r.status === "completed");
  const ok = done.filter((r) => r.conclusion === "success");
  const d = ok.map((r) => mins(r.run_started_at || r.created_at, r.updated_at));
  out.push(`| ${name} | ${done.length} | ${ok.length} | ${done.filter((r) => r.conclusion === "failure").length} | ${done.filter((r) => r.conclusion === "cancelled").length} | ${f(q(d, 0.5))} | ${f(q(d, 0.9))} | ${done.filter((r) => r.run_attempt > 1).length} |`);
}
out.push("");

// Jobs: durations, and flakes: a job that failed and then passed on the same commit.
const jobs = {}, outcome = {};
for (const r of runs.filter((x) => x.status === "completed").slice(0, 150)) {
  for (let a = 1; a <= (r.run_attempt || 1); a++) {
    const js = api(`repos/${repo}/actions/runs/${r.id}/attempts/${a}/jobs?per_page=100`).flatMap((p) => p.jobs);
    for (const j of js) {
      if (!j.completed_at || j.conclusion === "skipped") continue;
      const key = `${r.name} / ${j.name.replace(/\s*\(\d+ of \d+\)$/, " (part)")}`;
      if (j.conclusion === "success") (jobs[key] ||= []).push(mins(j.started_at, j.completed_at));
      // Per job of the matrix: one part failing while another passes is not a flake.
      const k2 = `${key}\u0000${j.name}\u0000${r.head_sha}`;
      (outcome[k2] ||= new Set()).add(j.conclusion);
    }
  }
}
const flaky = {};
for (const [k, s] of Object.entries(outcome)) if (s.has("failure") && s.has("success")) { const job = k.split("\u0000")[0]; flaky[job] = (flaky[job] || 0) + 1; }
out.push("| Job | Median min | p90 min | Flaky commits |", "|---|---|---|---|");
for (const [k, d] of Object.entries(jobs).sort((a, b) => q(b[1], 0.5) - q(a[1], 0.5)).slice(0, 25)) out.push(`| ${k} | ${f(q(d, 0.5))} | ${f(q(d, 0.9))} | ${flaky[k] || 0} |`);
out.push("");
const fl = Object.entries(flaky).sort((a, b) => b[1] - a[1]);
out.push(fl.length ? `**Flaky:** ${fl.map(([k, n]) => `${k} (${n})`).join("; ")}. Quarantine each that flaked twice (@quarantine), with an owner.` : "**Flaky:** none seen.");
const md = out.join("\n");
console.log(md);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + "\n");
