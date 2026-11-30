import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { open, mkdir, mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const runFile = promisify(execFile);
const projectRoot = fileURLToPath(new URL('..', import.meta.url));
export const sourceSql = new URL('../../bilibili-content-ops/sql/', import.meta.url);

function runMysql(file, args, options = {}) {
  return runFile(file, args, { windowsHide: true, timeout: 20000, ...options });
}

export async function withDemoDb(work) {
  if (process.platform !== 'win32') {
    throw new Error('本地演示启动器需要 Windows 和 MySQL 8.0 命令行工具');
  }
  const root = await realpath(projectRoot);
  const directory = await mkdtemp(join(root, '.mysql-run-'));
  const dataDirectory = join(directory, 'data');
  const memoryName = 'ops_agent_' + randomUUID().replaceAll('-', '');
  const serverArgs = [
    '--no-defaults', '--datadir=' + dataDirectory, '--innodb-undo-directory=' + dataDirectory,
    '--skip-log-bin', '--console',
  ];
  const clientArgs = [
    '--no-defaults', '--protocol=MEMORY', '--shared-memory-base-name=' + memoryName,
    '--user=root', '--connect-timeout=2',
  ];
  const clientEnv = { ...process.env, MYSQL_TEST_LOGIN_FILE: join(directory, 'unused-login-file') };
  delete clientEnv.MYSQL_PWD;
  delete clientEnv.CM_AI_API_KEY;
  let server;
  let serverExit;
  let serverError;
  let serverLog;

  function query(statement) {
    return new Promise((resolve, reject) => {
      const args = clientArgs.concat(
        '--default-character-set=utf8mb4', '--batch', '--raw', '--skip-column-names',
      );
      const child = execFile('mysql.exe', args, {
        env: clientEnv, windowsHide: true, timeout: 10000, maxBuffer: 4 * 1024 * 1024,
      }, (error, stdout, stderr) => {
        if (error) {
          reject(new Error(stderr.trim() || error.message));
        } else {
          resolve(stdout.trimEnd());
        }
      });
      child.stdin.on('error', () => {});
      child.stdin.end(statement, 'utf8');
    });
  }

  try {
    await mkdir(dataDirectory);
    await runMysql('mysqld.exe', serverArgs.concat('--initialize-insecure'), {
      cwd: dataDirectory, env: clientEnv,
    });
    serverLog = await open(join(directory, 'server.log'), 'w');
    server = spawn('mysqld.exe', serverArgs.concat(
      '--skip-networking', '--mysqlx=OFF', '--shared-memory',
      '--shared-memory-base-name=' + memoryName,
    ), { cwd: dataDirectory, env: clientEnv, windowsHide: true, stdio: ['ignore', serverLog.fd, serverLog.fd] });
    serverExit = new Promise((resolve) => {
      server.once('exit', resolve);
      server.once('error', (error) => { serverError = error; resolve(); });
    });

    let ready = false;
    for (let attempt = 0; attempt < 32; attempt++) {
      if (server.exitCode !== null || serverError) break;
      try {
        await query('SELECT 1;');
        ready = true;
        break;
      } catch {
        await setTimeout(350);
      }
    }
    if (!ready) {
      const log = await readFile(join(directory, 'server.log'), 'utf8');
      throw new Error('独立 MySQL 实例未启动。' + (serverError?.message || log.trim().slice(-1300)));
    }

    for (const file of ['01_schema.sql', '02_seed.sql']) {
      await query(await readFile(new URL(file, sourceSql), 'utf8'));
    }
    return await work(async (statement) => {
      const output = await query('USE bilibili_content_ops;\n' + statement);
      return output ? output.split(/\r?\n/).map((line) => JSON.parse(line)) : [];
    });
  } finally {
    if (server?.pid && server.exitCode === null) {
      try {
        await runMysql('mysqladmin.exe', clientArgs.concat('shutdown'), {
          env: clientEnv, timeout: 5000,
        });
      } catch {
        server.kill();
      }
      const deadline = setTimeout(8000, false, { ref: false });
      if (await Promise.race([serverExit.then(() => true), deadline]) === false) {
        server.kill();
        await serverExit;
      }
    }
    await serverLog?.close();
    const resolved = await realpath(directory);
    if (dirname(resolved) !== root || !basename(resolved).startsWith('.mysql-run-')) {
      throw new Error('无法确认临时数据库目录，已保留目录供核对');
    }
    await rm(resolved, { recursive: true, force: true, maxRetries: 3 });
  }
}
