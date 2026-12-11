const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync, existsSync, mkdtempSync, writeFileSync, rmSync } = require("node:fs");
const { resolve } = require("node:path");
const { tmpdir } = require("node:os");
const { randomUUID } = require("node:crypto");
const { EventEmitter, once } = require("node:events");
const { spawnSync } = require("node:child_process");
const ecosystem = require("../docs/ecosystem.config.cjs");
const root = resolve(__dirname, "..");
const read = (name) => readFileSync(resolve(root, name), "utf8");
const deploy = read("scripts/deploy-pi.sh");
const unit = read("docs/studypath-pm2.service");
const bash = process.env.BASH_PATH || (process.platform === "win32"
  ? "C:/Program Files/Git/bin/bash.exe" : "/bin/bash");

test("one isolated production process with bounded memory and graceful stop", () => {
  assert.equal(ecosystem.apps.length, 1);
  const app = ecosystem.apps[0];
  assert.equal(app.name, "studypath-backend");
  assert.equal(app.exec_mode, "fork");
  assert.equal(app.instances, 1);
  assert.equal(app.watch, false);
  assert.deepEqual(app.env, { NODE_ENV: "production", HOST: "127.0.0.1", PORT: "3003" });
  assert.deepEqual(app.node_args, ["--max-old-space-size=128", "--env-file=/run/credentials/studypath-pm2.service/production.env"]);
  assert.equal(app.max_memory_restart, "160M");
  assert.ok(app.kill_timeout < 20000);
  for (const setting of ["User=studypath", "Group=studypath", "--max-old-space-size=64",
    "Environment=PM2_HOME=/run/studypath-pm2", "RuntimeDirectoryMode=0700", "ProtectHome=true",
    "ProtectSystem=strict", "LoadCredential=production.env:/etc/studypath.env",
    "Conflicts=studypath.service", "KillMode=control-group", "UMask=0077"]) {
    assert.ok(unit.includes(setting), setting);
  }
  assert.match(unit, /ExecStart=.*pm2-runtime start .*--only studypath-backend/);
  assert.doesNotMatch(unit, /radit|resurrect/);
  assert.doesNotMatch(unit, /^EnvironmentFile=/m);
  assert.doesNotMatch(unit, /^Memory(?:Accounting|High|Max|SwapMax)=/m);
  for (const setting of ["PM2_LOG_FILE_PATH", "PM2_DUMP_FILE_PATH", "PM2_DUMP_BACKUP_FILE_PATH"]) {
    assert.ok(unit.includes(`Environment=${setting}=/dev/null`));
  }
  assert.equal(app.filter_env, true);
  assert.equal(app.disable_logs, true);
  assert.equal(app.pmx, false);
  assert.equal(app.out_file, "/dev/null");
  assert.equal(app.error_file, "/dev/null");
});

test("PM2 installation is exact, integrity locked, isolated and has no lifecycle execution", () => {
  const manifest = JSON.parse(read("scripts/pm2/package.json"));
  assert.deepEqual(manifest.dependencies, { pm2: "7.1.2" });
  const lock = read("scripts/pm2/pnpm-lock.yaml");
  assert.match(lock, /specifier: 7\.1\.2/);
  assert.match(lock, /pm2@7\.1\.2:\s+resolution: \{integrity: sha512-[A-Za-z0-9+/=]+\}/);
  assert.doesNotMatch(lock, /\b(?:tarball|file|link):|git\+/);
  assert.equal((lock.match(/resolution:/g) || []).length, (lock.match(/resolution: \{integrity: sha512-/g) || []).length);
  const prepare = read("scripts/prepare-pm2.sh");
  for (const flag of ["--frozen-lockfile", "--ignore-scripts", "--verify-store-integrity", "--store-dir", "--registry=https://registry.npmjs.org", "env -i"]) {
    assert.ok(prepare.includes(flag), flag);
  }
  assert.doesNotMatch(prepare, /radit|source_package|cp -aL|install -g/);
  assert.ok(prepare.indexOf("cmp -s") < prepare.indexOf('mv -T -- "$tmp"'));
});

test("backup and migrations precede swap; legacy disabled only after rollback is armed", () => {
  const steps = ["trap rollback EXIT", 'systemctl stop "$legacy"',
    '"$origin" backup "$backup_path"', '"$release/src/migrate.js" --checkpoint',
    'mv -f -- "$migration_path" "$data_path"', 'systemctl disable "$legacy"',
    "start_attempted=1", 'systemctl start "$service"'];
  let offset = deploy.indexOf("trap rollback EXIT");
  for (const step of steps) {
    const index = deploy.indexOf(step, offset);
    assert.ok(index >= offset, step);
    offset = index + step.length;
  }
  assert.match(deploy, /Existing SQLite database required/);
  assert.match(deploy, /deployment-state/);
  assert.doesNotMatch(deploy, /393216|memory controller required|MemorySwapMax=/);
  assert.doesNotMatch(deploy, /rm -f -- "\$data_path"(?:\s|$)/);
  for (const name of ["scripts/deploy-pi.sh", "scripts/prepare-pm2.sh", "scripts/deploy.ps1"]) {
    assert.doesNotMatch(read(name), /pm2\s+(restart all|kill|save|startup)/);
  }
});

test("shell syntax for each production script", () => {
  assert.ok(existsSync(bash), "Set BASH_PATH to a Bash installation");
  for (const name of ["scripts/deploy-pi.sh", "scripts/prepare-pm2.sh", "scripts/bootstrap-pi.sh"]) {
    const bytes = readFileSync(resolve(root, name));
    assert.ok(!bytes.includes(13), `${name} must contain LF only`);
    assert.equal(bytes.subarray(0, 2).toString(), "#!", `${name} must not have a BOM`);
    const result = spawnSync(bash, ["-n", name], { cwd: root, encoding: "utf8" });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
  }
});

for (const controllers of ["cpu io pids\n", "cpu io memory pids\n", null]) {
  test(`cgroup memory limits are optional: ${controllers === null ? "missing controller file" : controllers.trim()}`, () => {
    const dir = mkdtempSync(resolve(tmpdir(), "studypath-memory-test-"));
    try {
      const controllerFile = resolve(dir, "controllers");
      if (controllers !== null) writeFileSync(controllerFile, controllers);
      const unitFile = resolve(dir, "studypath-pm2.service");
      writeFileSync(unitFile, unit);
      const block = deploy.slice(deploy.indexOf("# Optional cgroup limits"), deploy.indexOf("systemd-analyze verify"))
        .replaceAll("/sys/fs/cgroup/cgroup.controllers", '"$1"');
      const result = spawnSync(bash, ["-c", `set -Eeuo pipefail\nrelease=$2\n${block}`, "memory-test",
        controllerFile.replaceAll("\\", "/"), dir.replaceAll("\\", "/")], { encoding: "utf8" });
      assert.ifError(result.error);
      assert.equal(result.status, 0, result.stderr);
      const generated = readFileSync(unitFile, "utf8");
      if (controllers?.includes("memory")) {
        assert.match(generated, /MemoryHigh=224M\nMemoryMax=256M/);
      } else {
        assert.equal(generated, unit, "Absent controller must leave base unit usable without a cap");
        assert.match(result.stdout, /without a cgroup memory cap/);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

// Execute the actual rollback function with mocked OS operations. No server,
// service, production directory or database is accessed by these scenarios.
for (const scenario of [
  { name: "migration failure leaves live database untouched", swapped: 0, started: 0, oldPm2: 0 },
  { name: "failure after swap restores backup before restarting legacy", swapped: 1, started: 0, oldPm2: 0 },
  { name: "failure after start retains new writes and restores legacy", swapped: 1, started: 1, oldPm2: 0 },
  { name: "later deployment failure restores previous PM2 supervisor", swapped: 1, started: 1, oldPm2: 1 },
  { name: "failed PM2 stop blocks rollback before data or code changes", swapped: 1, started: 0, oldPm2: 0, failStop: true },
  { name: "failed database restore never restarts a supervisor", swapped: 1, started: 0, oldPm2: 0, failRestore: true },
  { name: "failed release link restore never restarts a supervisor", swapped: 1, started: 1, oldPm2: 0, failLink: true },
  { name: "failed previous PM2 unit restore never restarts a supervisor", swapped: 1, started: 1, oldPm2: 1, failUnit: true },
]) {
  test(scenario.name, () => {
    const fn = deploy.slice(deploy.indexOf("rollback() {"), deploy.indexOf("trap rollback EXIT"));
    const mock = `
      set +e
      changed=1; database_swapped=${scenario.swapped}; start_attempted=${scenario.started}
      was_active=${scenario.oldPm2}; was_enabled=${scenario.oldPm2}
      legacy_active=$((1-was_active)); legacy_enabled=$((1-was_active))
      had_unit=${scenario.oldPm2}; previous=/old-release; release=/new-release
      service=studypath-pm2.service; legacy=studypath.service
      base=/mock; release_id=test; current=/mock/current; unit=/mock/unit
      migration_path=/mock/migration; backup_path=/mock/backup
      systemctl() { echo "systemctl $*"; if [[ $1 == stop ]]; then return ${scenario.failStop ? 1 : 0}; fi; }
      restore_database() { echo restore_database; return ${scenario.failRestore ? 1 : 0}; }
      rm() { :; }; ln() { return ${scenario.failLink ? 1 : 0}; }; mv() { :; }; install() { return ${scenario.failUnit ? 1 : 0}; }
      ${fn}
      false
      rollback
    `;
    const result = spawnSync(bash, ["-c", mock], { encoding: "utf8" });
    assert.ifError(result.error);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stdout, /systemctl stop studypath-pm2.service/);
    if (scenario.failStop || scenario.failRestore || scenario.failLink || scenario.failUnit) {
      assert.doesNotMatch(result.stdout, /systemctl start/);
      assert.match(result.stderr, /ROLLBACK BLOCKED/);
      if (scenario.failStop) assert.doesNotMatch(result.stdout, /restore_database/);
      return;
    }
    assert.equal(result.stdout.includes("restore_database"), Boolean(scenario.swapped && !scenario.started));
    const previousService = scenario.oldPm2 ? "studypath-pm2.service" : "studypath.service";
    assert.ok(result.stdout.includes(`systemctl enable ${previousService}`));
    assert.ok(result.stdout.includes(`systemctl start ${previousService}`));
    if (scenario.swapped && !scenario.started) {
      assert.ok(result.stdout.indexOf("restore_database") < result.stdout.indexOf(`systemctl start ${previousService}`));
    }
    if (scenario.swapped && scenario.started) assert.match(result.stderr, /avoid losing any new writes/);
  });
}

test("PM2 7.1.2 honors the unit's null dump and log paths", () => {
  const names = ["PM2_LOG_FILE_PATH", "PM2_DUMP_FILE_PATH", "PM2_DUMP_BACKUP_FILE_PATH"];
  const previous = names.map((key) => process.env[key]);
  try {
    for (const key of names) process.env[key] = "/dev/null";
    const paths = require("./pm2/node_modules/pm2/paths.js")("/run/studypath-pm2");
    assert.equal(paths.PM2_LOG_FILE_PATH, "/dev/null");
    assert.equal(paths.DUMP_FILE_PATH, "/dev/null");
    assert.equal(paths.DUMP_BACKUP_FILE_PATH, "/dev/null");
  } finally {
    names.forEach((key, index) => {
      if (previous[index] === undefined) delete process.env[key]; else process.env[key] = previous[index];
    });
  }
});

test("actual PM2 fork loads child-only credential and discards secret output", { timeout: 20000 }, async () => {
  // No PM2 daemon or socket is created: exercise its real fork implementation
  // with a small bus stand-in, a disposable child and a synthetic credential.
  const dir = mkdtempSync(resolve(tmpdir(), "studypath-pm2-test-"));
  const oldHome = process.env.PM2_HOME;
  process.env.PM2_HOME = dir;
  const canary = `synthetic-${randomUUID()}`;
  const credential = resolve(dir, "production.env");
  writeFileSync(credential, `STUDYPATH_AI_API_KEY=${canary}\n`, { mode: 0o600 });
  const fixture = resolve(dir, "fixture.cjs");
  writeFileSync(fixture, `
    console.log(process.env.STUDYPATH_AI_API_KEY);
    console.error(process.env.STUDYPATH_AI_API_KEY);
    process.send({ type: 'fixture', data: { loaded: !!process.env.STUDYPATH_AI_API_KEY } });
    setTimeout(() => process.exit(0), 50);
  `);
  let child;
  let timer;
  try {
    const pm2Root = resolve(root, "scripts/pm2/node_modules/pm2");
    assert.equal(require(resolve(pm2Root, "package.json")).version, "7.1.2");
    const god = { bus: new EventEmitter(), logAndGenerateError: (error) => { throw error; } };
    const messages = [];
    god.bus.on("log:out", (data) => messages.push(data));
    god.bus.on("log:err", (data) => messages.push(data));
    let loaded = false;
    god.bus.on("fixture", (message) => { loaded = message.data.loaded; });
    require(resolve(pm2Root, "lib/God/ForkMode.js"))(god);
    const app = ecosystem.apps[0];
    const pm2Env = {
      ...app.env, name: app.name, pm_id: 0, pm_exec_path: fixture,
      pm_cwd: dir, exec_interpreter: process.execPath,
      node_args: [app.node_args[0], `--env-file=${credential}`],
      disable_logs: app.disable_logs, pmx: false, automation: false,
      pm_out_log_path: app.out_file, pm_err_log_path: app.error_file,
      pm_pid_path: resolve(dir, "child.pid"),
    };
    child = await new Promise((resolveChild, reject) => god.forkMode(pm2Env,
      (error, proc) => error ? reject(error) : resolveChild(proc)));
    await Promise.race([
      once(child, "close"),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("Fixture timed out")), 12000); }),
    ]);
    assert.ok(loaded, "Backend child must receive the credential");
    assert.equal(messages.length, 0, "App stdout/stderr must never reach PM2 log bus");
    assert.ok(!JSON.stringify(child.pm2_env).includes(canary), "PM2 state/dump must contain no credential value");
    assert.equal(existsSync(resolve(dir, "dump.pm2")), false);
  } finally {
    clearTimeout(timer);
    if (child && child.exitCode === null) child.kill();
    if (oldHome === undefined) delete process.env.PM2_HOME; else process.env.PM2_HOME = oldHome;
    rmSync(dir, { recursive: true, force: true });
  }
});
