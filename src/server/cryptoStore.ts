import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

interface EncryptedEnvelope {
  v: 1;
  alg: 'aes-256-gcm';
  iv: string;
  tag: string;
  data: string;
}

export interface PersistedSession {
  userId: string;
  expiresAt: number;
  createdAt: number;
}

/**
 * 派生 32 字节主加密密钥：
 * 1. 优先读取环境变量 AIBASE_MASTER_KEY；
 * 2. 若未配置，则在 DATA_DIR 下自动生成 0600 权限的随机主密钥文件（重启保持可解密）。
 */
export function resolveMasterKey(dataDir: string): { key: Buffer; source: 'env' | 'local_keyfile' } {
  const envKey = (process.env.AIBASE_MASTER_KEY || '').trim();
  if (envKey) {
    return {
      key: crypto.createHash('sha256').update(envKey, 'utf8').digest(),
      source: 'env',
    };
  }
  const keyFile = path.resolve(dataDir, '.master.key');
  if (!keyFile.startsWith(path.resolve(dataDir) + path.sep)) {
    throw new Error('Invalid master key path');
  }
  if (fs.existsSync(keyFile)) {
    const hex = fs.readFileSync(keyFile, 'utf8').trim();
    if (/^[a-f0-9]{64}$/i.test(hex)) {
      return { key: Buffer.from(hex, 'hex'), source: 'local_keyfile' };
    }
  }
  const fresh = crypto.randomBytes(32);
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(keyFile, fresh.toString('hex'), { encoding: 'utf8', mode: 0o600 });
  return { key: fresh, source: 'local_keyfile' };
}

export function encryptJsonPayload(payload: unknown, key: Buffer): EncryptedEnvelope {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    v: 1,
    alg: 'aes-256-gcm',
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: encrypted.toString('base64'),
  };
}

export function decryptJsonPayload<T>(raw: unknown, key: Buffer): T {
  if (!raw || typeof raw !== 'object') {
    throw new Error('无效的密文载荷');
  }
  const env = raw as Partial<EncryptedEnvelope>;
  if (env.v !== 1 || env.alg !== 'aes-256-gcm' || !env.iv || !env.tag || !env.data) {
    throw new Error('密文信封格式不受支持');
  }
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(env.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(env.tag, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(env.data, 'base64')),
    decipher.final(),
  ]);
  return JSON.parse(decrypted.toString('utf8')) as T;
}

/**
 * 读取加密凭据文件（若检测到旧版明文 JSON 自动平滑迁移为 AES-256-GCM 密文落盘）
 */
export function loadEncryptedJsonFile<T>(filePath: string, key: Buffer, fallback: T): T {
  if (!fs.existsSync(filePath)) {
    saveEncryptedJsonFile(filePath, fallback, key);
    return fallback;
  }
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (raw && typeof raw === 'object' && raw.alg === 'aes-256-gcm' && raw.v === 1) {
      return decryptJsonPayload<T>(raw, key);
    }
    // 兼容旧版明文文件：读取后立即升级加密落盘
    const migrated = raw as T;
    saveEncryptedJsonFile(filePath, migrated, key);
    return migrated;
  } catch {
    return fallback;
  }
}

export function saveEncryptedJsonFile(filePath: string, data: unknown, key: Buffer): void {
  const envelope = encryptJsonPayload(data, key);
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(envelope, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

/**
 * 持久化会话表（重启服务不丢失已登录会话，同时自动清理过期 Token）
 */
export class PersistentSessionStore {
  private sessions: Map<string, PersistedSession>;
  private readonly filePath: string;
  private readonly key: Buffer;
  private readonly ttlMs: number;

  constructor(filePath: string, key: Buffer, ttlMs = 1000 * 60 * 60 * 24) {
    this.filePath = filePath;
    this.key = key;
    this.ttlMs = ttlMs;
    const loaded = loadEncryptedJsonFile<Record<string, PersistedSession>>(filePath, key, {});
    this.sessions = new Map(Object.entries(loaded));
    this.pruneExpired();
  }

  private persist() {
    const obj: Record<string, PersistedSession> = {};
    for (const [k, v] of this.sessions.entries()) {
      obj[k] = v;
    }
    saveEncryptedJsonFile(this.filePath, obj, this.key);
  }

  pruneExpired() {
    const now = Date.now();
    let changed = false;
    for (const [token, entry] of this.sessions.entries()) {
      if (now > entry.expiresAt) {
        this.sessions.delete(token);
        changed = true;
      }
    }
    if (changed) this.persist();
  }

  create(userId: string): string {
    const token = crypto.randomBytes(32).toString('hex');
    const now = Date.now();
    this.sessions.set(token, { userId, createdAt: now, expiresAt: now + this.ttlMs });
    this.persist();
    return token;
  }

  resolve(token: string): string | null {
    const entry = this.sessions.get(token);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.sessions.delete(token);
      this.persist();
      return null;
    }
    return entry.userId;
  }

  revoke(token: string) {
    if (this.sessions.delete(token)) {
      this.persist();
    }
  }

  revokeByUser(userId: string) {
    let changed = false;
    for (const [token, entry] of this.sessions.entries()) {
      if (entry.userId === userId) {
        this.sessions.delete(token);
        changed = true;
      }
    }
    if (changed) this.persist();
  }
}
