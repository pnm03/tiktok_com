import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from '../utils/paths.js';
import { eventBus } from './events.js';

export const UPDATE_RESTART_EXIT_CODE = 42;

let lastCheckResult = null;
let lastCheckedAt = 0;
let checkInFlight = null;
let updateInProgress = false;
let periodicTimer = null;
let restartCallback = null;

export function registerRestartHandler(fn) {
  restartCallback = fn;
}

function runCmd(cmd, args, timeoutMs = 25000) {
  return new Promise((resolve, reject) => {
    execFile(
      cmd,
      args,
      {
        cwd: ROOT_DIR,
        timeout: timeoutMs,
        windowsHide: true,
        maxBuffer: 2 * 1024 * 1024,
      },
      (err, stdout, stderr) => {
        if (err) {
          const msg = String(stderr || stdout || err.message || 'Command failed').trim();
          const e = new Error(msg);
          e.code = err.code;
          return reject(e);
        }
        resolve({ stdout: String(stdout || '').trim(), stderr: String(stderr || '').trim() });
      }
    );
  });
}

function runNpm(args, timeoutMs = 180000) {
  const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  return runCmd(npmBin, args, timeoutMs);
}

export async function checkForUpdates({ force = false } = {}) {
  if (!force && lastCheckResult && Date.now() - lastCheckedAt < 30000) {
    return { ...lastCheckResult, updating: updateInProgress };
  }
  if (checkInFlight) return checkInFlight;

  checkInFlight = (async () => {
    const hasGitDir = fs.existsSync(path.join(ROOT_DIR, '.git'));
    if (!hasGitDir) {
      const res = {
        supported: false,
        hasUpdate: false,
        behindCount: 0,
        branch: '',
        repoUrl: '',
        localCommit: '',
        localMessage: '',
        remoteCommit: '',
        commits: [],
        checkedAt: new Date().toISOString(),
        updating: updateInProgress,
        error: 'Thư mục chưa kết nối Git. Hãy git clone từ GitHub để dùng cập nhật tự động.',
      };
      lastCheckResult = res;
      lastCheckedAt = Date.now();
      return res;
    }

    try {
      const [{ stdout: branchRaw }, { stdout: repoUrl }, { stdout: localInfo }] = await Promise.all([
        runCmd('git', ['rev-parse', '--abbrev-ref', 'HEAD'], 8000).catch(() => ({ stdout: 'main' })),
        runCmd('git', ['remote', 'get-url', 'origin'], 8000).catch(() => ({ stdout: '' })),
        runCmd('git', ['log', '-1', '--pretty=format:%h|%s|%ci'], 8000).catch(() => ({ stdout: '' })),
      ]);

      const branch = branchRaw && branchRaw !== 'HEAD' ? branchRaw : 'main';
      const [localCommit = '', localMessage = '', localDate = ''] = localInfo.split('|');

      if (!repoUrl) {
        const res = {
          supported: false,
          hasUpdate: false,
          behindCount: 0,
          branch,
          repoUrl: '',
          localCommit,
          localMessage,
          localDate,
          remoteCommit: localCommit,
          commits: [],
          checkedAt: new Date().toISOString(),
          updating: updateInProgress,
          error: 'Chưa gắn remote origin GitHub.',
        };
        lastCheckResult = res;
        lastCheckedAt = Date.now();
        return res;
      }

      await runCmd('git', ['fetch', 'origin', branch, '--quiet'], 20000);

      const { stdout: countStr } = await runCmd('git', ['rev-list', '--count', `HEAD..origin/${branch}`], 8000);
      const behindCount = Math.max(0, Number(countStr) || 0);

      const { stdout: remoteCommit } = await runCmd('git', ['rev-parse', '--short', `origin/${branch}`], 8000).catch(
        () => ({ stdout: localCommit })
      );

      let commits = [];
      if (behindCount > 0) {
        const { stdout: logOut } = await runCmd(
          'git',
          ['log', `HEAD..origin/${branch}`, '--pretty=format:%h|%s|%ci', '-n', '5'],
          8000
        ).catch(() => ({ stdout: '' }));
        commits = logOut
          .split(/\r?\n/)
          .filter(Boolean)
          .map((line) => {
            const [hash = '', message = '', date = ''] = line.split('|');
            return { hash, message, date };
          });
      }

      const prevRemote = lastCheckResult?.remoteCommit || '';
      const res = {
        supported: true,
        hasUpdate: behindCount > 0,
        behindCount,
        branch,
        repoUrl,
        localCommit,
        localMessage,
        localDate,
        remoteCommit,
        commits,
        checkedAt: new Date().toISOString(),
        updating: updateInProgress,
        error: '',
      };

      lastCheckResult = res;
      lastCheckedAt = Date.now();

      if (res.hasUpdate && res.remoteCommit !== prevRemote) {
        eventBus.broadcast('app:update', res);
      }

      return res;
    } catch (err) {
      const res = {
        supported: true,
        hasUpdate: lastCheckResult?.hasUpdate || false,
        behindCount: lastCheckResult?.behindCount || 0,
        branch: lastCheckResult?.branch || 'main',
        repoUrl: lastCheckResult?.repoUrl || '',
        localCommit: lastCheckResult?.localCommit || '',
        localMessage: lastCheckResult?.localMessage || '',
        remoteCommit: lastCheckResult?.remoteCommit || '',
        commits: lastCheckResult?.commits || [],
        checkedAt: new Date().toISOString(),
        updating: updateInProgress,
        error: `Không kiểm tra được GitHub: ${err.message}`,
      };
      lastCheckResult = res;
      lastCheckedAt = Date.now();
      return res;
    }
  })();

  try {
    return await checkInFlight;
  } finally {
    checkInFlight = null;
  }
}

export async function applyUpdate() {
  if (updateInProgress) {
    throw new Error('Đang trong quá trình cập nhật, vui lòng chờ vài giây.');
  }
  if (!fs.existsSync(path.join(ROOT_DIR, '.git'))) {
    throw new Error('Thư mục hiện tại không phải repo Git.');
  }

  updateInProgress = true;
  eventBus.broadcast('app:update', { ...(lastCheckResult || {}), updating: true });

  try {
    const { stdout: branchRaw } = await runCmd('git', ['rev-parse', '--abbrev-ref', 'HEAD'], 8000).catch(() => ({
      stdout: 'main',
    }));
    const branch = branchRaw && branchRaw !== 'HEAD' ? branchRaw : 'main';
    const { stdout: fromCommit } = await runCmd('git', ['rev-parse', '--short', 'HEAD'], 8000).catch(() => ({
      stdout: '',
    }));

    await runCmd('git', ['fetch', 'origin', branch], 25000);

    const { stdout: diffFilesRaw } = await runCmd('git', ['diff', '--name-only', `HEAD..origin/${branch}`], 8000).catch(
      () => ({ stdout: '' })
    );
    const diffFiles = diffFilesRaw
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (diffFiles.length === 0) {
      updateInProgress = false;
      const fresh = await checkForUpdates({ force: true });
      return {
        ok: true,
        updated: false,
        restarting: false,
        message: 'App đang ở phiên bản mới nhất rồi!',
        status: fresh,
      };
    }

    // Thử pull fast-forward trước; nếu có file tracked bị khác line-ending/dist thì đồng bộ sạch về origin/<branch>.
    // Thư mục data/ nằm trong .gitignore nên DB, tài khoản TikTok và cookie web buff luôn an toàn tuyệt đối.
    try {
      await runCmd('git', ['pull', '--ff-only', 'origin', branch], 30000);
    } catch {
      await runCmd('git', ['reset', '--hard', `origin/${branch}`], 30000);
    }

    const { stdout: toCommit } = await runCmd('git', ['rev-parse', '--short', 'HEAD'], 8000).catch(() => ({
      stdout: '',
    }));

    const pkgChanged = diffFiles.some((f) => f === 'package.json' || f === 'package-lock.json');
    if (pkgChanged) {
      await runNpm(['install'], 180000).catch(() => {});
    }

    const clientSrcChanged = diffFiles.some((f) => f.startsWith('client/src/'));
    const clientDistChanged = diffFiles.some((f) => f.startsWith('client/dist/'));
    if (clientSrcChanged && !clientDistChanged && fs.existsSync(path.join(ROOT_DIR, 'client', 'node_modules'))) {
      await runNpm(['run', 'build'], 180000).catch(() => {});
    }

    lastCheckResult = {
      ...(lastCheckResult || {}),
      hasUpdate: false,
      behindCount: 0,
      localCommit: toCommit,
      remoteCommit: toCommit,
      commits: [],
      updating: false,
      checkedAt: new Date().toISOString(),
    };
    lastCheckedAt = Date.now();

    // Lên lịch tự khởi động lại server (start.bat sẽ bắt exit code 42 và mở lại ngay)
    setTimeout(() => {
      if (typeof restartCallback === 'function') {
        restartCallback(UPDATE_RESTART_EXIT_CODE);
      } else {
        process.exit(UPDATE_RESTART_EXIT_CODE);
      }
    }, 900);

    return {
      ok: true,
      updated: true,
      restarting: true,
      fromCommit,
      toCommit,
      changedCount: diffFiles.length,
      message: `Đã cập nhật lên bản ${toCommit}! Đang tự khởi động lại máy chủ...`,
    };
  } catch (err) {
    updateInProgress = false;
    throw err;
  }
}

export function startUpdateChecker() {
  if (periodicTimer) return;
  // Kiểm tra nhẹ sau khi khởi động 15 giây, sau đó mỗi 3 phút kiểm tra 1 lần
  setTimeout(() => {
    checkForUpdates({ force: true }).catch(() => {});
  }, 15000);
  periodicTimer = setInterval(() => {
    checkForUpdates({ force: true }).catch(() => {});
  }, 3 * 60 * 1000);
  if (typeof periodicTimer.unref === 'function') periodicTimer.unref();
}

export function stopUpdateChecker() {
  if (periodicTimer) {
    clearInterval(periodicTimer);
    periodicTimer = null;
  }
}
