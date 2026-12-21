import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config/env.js';
import { isDbConfigured, dbGetUpload } from './db.js';

let syncQueue = Promise.resolve();

function gitBlobSha1(buffer) {
  const header = Buffer.from(`blob ${buffer.length}\0`, 'utf8');
  return crypto.createHash('sha1').update(header).update(buffer).digest('hex');
}

function collectReferencedUploadFilenames(storeData) {
  const found = new Set();
  const re = /\/uploads\/([A-Za-z0-9._-]+)/g;
  const walk = (val) => {
    if (typeof val === 'string') {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(val)) !== null) {
        found.add(m[1]);
      }
      return;
    }
    if (Array.isArray(val)) {
      val.forEach(walk);
      return;
    }
    if (val && typeof val === 'object') {
      Object.values(val).forEach(walk);
    }
  };
  walk(storeData);
  return [...found];
}

async function readUploadBytes(filename) {
  const diskPath = path.join(config.paths.uploadsDir, filename);
  const fromPrimary = await fs.readFile(diskPath).catch(() => null);
  if (fromPrimary?.length) return fromPrimary;

  if (config.paths.seedUploadsDir && config.paths.seedUploadsDir !== config.paths.uploadsDir) {
    const fromSeed = await fs.readFile(path.join(config.paths.seedUploadsDir, filename)).catch(() => null);
    if (fromSeed?.length) return fromSeed;
  }

  if (isDbConfigured()) {
    const fromDb = await dbGetUpload(filename).catch(() => null);
    if (fromDb?.buffer?.length) return fromDb.buffer;
  }
  return null;
}

async function ghRequest(apiPath, { method = 'GET', body } = {}) {
  const { token, repo } = config.github;
  const url = `https://api.github.com/repos/${repo}${apiPath}`;
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'halftoned-staging-sync',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const payload = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error(payload?.message || `GitHub API HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return payload;
}

async function commitOnce(storeData, commitMessage) {
  const { branch, repo, commitName, commitEmail } = config.github;
  const encodedBranch = branch.split('/').map(encodeURIComponent).join('/');
  const ref = await ghRequest(`/git/ref/heads/${encodedBranch}`);
  const baseCommitSha = ref?.object?.sha;
  if (!baseCommitSha) throw new Error(`Branch ref heads/${branch} has no SHA.`);

  const baseCommit = await ghRequest(`/git/commits/${baseCommitSha}`);
  const baseTreeSha = baseCommit?.tree?.sha;
  if (!baseTreeSha) throw new Error(`Commit ${baseCommitSha} has no tree SHA.`);

  const remoteTree = await ghRequest(`/git/trees/${baseTreeSha}?recursive=1`);
  const remoteEntries = Array.isArray(remoteTree?.tree) ? remoteTree.tree : [];
  const remoteByPath = new Map(remoteEntries.map((item) => [item.path, item]));

  const jsonContent = `${JSON.stringify(storeData, null, 2)}\n`;
  const jsonBuf = Buffer.from(jsonContent, 'utf8');
  const nextJsonSha = gitBlobSha1(jsonBuf);
  const existingJson = remoteByPath.get('data/store-data.json');

  const treeEntries = [];
  if (!existingJson || existingJson.sha !== nextJsonSha) {
    treeEntries.push({
      path: 'data/store-data.json',
      mode: '100644',
      type: 'blob',
      content: jsonContent,
    });
  }

  const uploadedFiles = [];
  const referenced = collectReferencedUploadFilenames(storeData);
  for (const filename of referenced) {
    const relPath = `data/uploads/${filename}`;
    if (remoteByPath.has(relPath)) continue;
    const buf = await readUploadBytes(filename);
    if (!buf?.length) continue;
    const blob = await ghRequest('/git/blobs', {
      method: 'POST',
      body: {
        content: buf.toString('base64'),
        encoding: 'base64',
      },
    });
    treeEntries.push({
      path: relPath,
      mode: '100644',
      type: 'blob',
      sha: blob.sha,
    });
    uploadedFiles.push(filename);
  }

  if (!treeEntries.length) {
    return {
      enabled: true,
      synced: true,
      skipped: true,
      repo,
      branch,
      commitSha: baseCommitSha,
      shortSha: baseCommitSha.slice(0, 7),
      uploadedFiles: [],
    };
  }

  const nextTree = await ghRequest('/git/trees', {
    method: 'POST',
    body: {
      base_tree: baseTreeSha,
      tree: treeEntries,
    },
  });

  const nextCommit = await ghRequest('/git/commits', {
    method: 'POST',
    body: {
      message: commitMessage || `chore(staging): update storefront catalog & blogs [skip ci-noise]`,
      tree: nextTree.sha,
      parents: [baseCommitSha],
      author: {
        name: commitName,
        email: commitEmail,
        date: new Date().toISOString(),
      },
    },
  });

  await ghRequest(`/git/refs/heads/${encodedBranch}`, {
    method: 'PATCH',
    body: {
      sha: nextCommit.sha,
      force: false,
    },
  });

  return {
    enabled: true,
    synced: true,
    skipped: false,
    repo,
    branch,
    commitSha: nextCommit.sha,
    shortSha: nextCommit.sha.slice(0, 7),
    commitUrl: `https://github.com/${repo}/commit/${nextCommit.sha}`,
    uploadedFiles,
  };
}

/**
 * Commits Staging's published data/store-data.json (+ any newly referenced data/uploads/*)
 * to the configured GitHub branch (`stag` by default). Never runs in local or live roles.
 */
export function syncStoreToGitBranch(storeData, { commitMessage } = {}) {
  if (!config.github.enabled) {
    return Promise.resolve({
      enabled: false,
      synced: false,
      repo: config.github.repo,
      branch: config.github.branch,
    });
  }

  const task = syncQueue.then(async () => {
    try {
      return await commitOnce(storeData, commitMessage);
    } catch (err) {
      if (err?.status === 409 || err?.status === 422) {
        try {
          return await commitOnce(storeData, commitMessage);
        } catch (retryErr) {
          console.error('[git-sync] Failed after retry:', retryErr);
          return {
            enabled: true,
            synced: false,
            repo: config.github.repo,
            branch: config.github.branch,
            error: retryErr?.message || 'Git sync conflict.',
          };
        }
      }
      console.error('[git-sync] Failed:', err);
      return {
        enabled: true,
        synced: false,
        repo: config.github.repo,
        branch: config.github.branch,
        error: err?.message || 'GitHub sync failed.',
      };
    }
  });

  syncQueue = task.catch(() => {});
  return task;
}
