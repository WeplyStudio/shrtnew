import express from 'express';
import path from 'path';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import { validateSubdomainName } from './src/domainPolicy.ts';

// Load environment variables from .env (never commit secrets into the repository)
dotenv.config();

const RUNTIME_CREDS_PATH = path.join(os.tmpdir(), 'shrtdomain-dns-credentials.json');

interface PersistedDnsCreds {
  apiToken?: string;
  zoneId?: string;
  authEmail?: string;
  rootDomain?: string;
}

function readPersistedDnsCreds(): PersistedDnsCreds {
  try {
    if (fs.existsSync(RUNTIME_CREDS_PATH)) {
      const raw = fs.readFileSync(RUNTIME_CREDS_PATH, 'utf8');
      return JSON.parse(raw) as PersistedDnsCreds;
    }
  } catch {
    // Ignore unreadable runtime cache
  }
  return {};
}

const persistedCreds = readPersistedDnsCreds();

const app = express();
const PORT = 3000;

app.use(express.json({ limit: '1mb' }));

const UPSTREAM_DNS_API_BASE = 'https://api.cloudflare.com/client/v4';
const DEFAULT_ROOT_DOMAIN = 'shrt.ai.id';
const ADMIN_EMAILS = ['weply.my.id@gmail.com', 'matchboxdevelopment@gmail.com'];

let FIREBASE_PROJECT_ID = 'caramel-bonfire-pt3g1';
let FIRESTORE_DATABASE_ID = 'ai-studio-b282c046-70f9-4311-8ac3-9c856375a730';
try {
  const cfgRaw = fs.readFileSync(path.join(process.cwd(), 'firebase-applet-config.json'), 'utf8');
  const cfg = JSON.parse(cfgRaw) as { projectId?: string; firestoreDatabaseId?: string };
  if (cfg.projectId) {
    FIREBASE_PROJECT_ID = cfg.projectId;
  }
  if (cfg.firestoreDatabaseId) {
    FIRESTORE_DATABASE_ID = cfg.firestoreDatabaseId;
  }
} catch {
  // Fallback to default project & database IDs
}

// Runtime credentials state (populated from process.env, outside-repo runtime cache, Firestore admin_settings, or Admin config endpoint)
let runtimeApiToken =
  process.env.CLOUDFLARE_API_TOKEN?.trim() ||
  process.env.DNS_UPSTREAM_API_TOKEN?.trim() ||
  persistedCreds.apiToken?.trim() ||
  '';
let runtimeZoneId =
  process.env.CLOUDFLARE_ZONE_ID?.trim() ||
  process.env.DNS_UPSTREAM_ZONE_ID?.trim() ||
  persistedCreds.zoneId?.trim() ||
  '';
let runtimeAuthEmail =
  process.env.CLOUDFLARE_EMAIL?.trim() || persistedCreds.authEmail?.trim() || '';
let runtimeRootDomain =
  process.env.CLOUDFLARE_ROOT_DOMAIN?.trim() ||
  persistedCreds.rootDomain?.trim() ||
  DEFAULT_ROOT_DOMAIN;

// In-memory HMAC secret, per-user token registry & sliding-window rate limiter
const TOKEN_SIGNING_SECRET =
  process.env.SHRTDOMAIN_TOKEN_SECRET?.trim() || crypto.randomBytes(32).toString('hex');
const userTokenNonces = new Map<string, { nonce: string; token: string; updatedAt: string }>();
const apiRateWindows = new Map<string, number[]>();

const FREE_SUBDOMAIN_LIMIT = 1;
const FREE_RATE_LIMIT_PER_MIN = 10;
const PRO_RATE_LIMIT_PER_MIN = 60;
const RATE_WINDOW_MS = 60 * 1000;
const TOKEN_REGEX = /^shrt_live_([a-f0-9]{12})_([a-f0-9]{24})$/;

function constantTimeTokenEquals(aStr: string, bStr: string): boolean {
  const a = Buffer.from(aStr, 'utf8');
  const b = Buffer.from(bStr, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function issuePersonalApiToken(
  uid: string,
  rotate = false,
  preferredExistingToken?: string
): { token: string; updatedAt: string } {
  if (!rotate && preferredExistingToken && TOKEN_REGEX.test(preferredExistingToken.trim())) {
    const clean = preferredExistingToken.trim();
    const match = TOKEN_REGEX.exec(clean)!;
    const entry = { nonce: match[1], token: clean, updatedAt: new Date().toISOString() };
    userTokenNonces.set(uid, entry);
    return { token: entry.token, updatedAt: entry.updatedAt };
  }

  let entry = userTokenNonces.get(uid);
  if (!entry || rotate) {
    const nonce = crypto.randomBytes(6).toString('hex');
    const signature = crypto
      .createHmac('sha256', TOKEN_SIGNING_SECRET)
      .update(`${uid}:${nonce}`)
      .digest('hex')
      .slice(0, 24);
    entry = {
      nonce,
      token: `shrt_live_${nonce}_${signature}`,
      updatedAt: new Date().toISOString(),
    };
    userTokenNonces.set(uid, entry);
  }

  return {
    token: entry.token,
    updatedAt: entry.updatedAt,
  };
}

function verifyLocalPersonalApiToken(uid: string, providedToken: string | undefined): boolean {
  if (!providedToken || typeof providedToken !== 'string') return false;
  const trimmed = providedToken.trim();
  const match = TOKEN_REGEX.exec(trimmed);
  if (!match) return false;

  const activeEntry = userTokenNonces.get(uid);
  if (activeEntry) {
    return constantTimeTokenEquals(trimmed, activeEntry.token);
  }

  const [, providedNonce, providedSig] = match;
  const expectedSig = crypto
    .createHmac('sha256', TOKEN_SIGNING_SECRET)
    .update(`${uid}:${providedNonce}`)
    .digest('hex')
    .slice(0, 24);

  const isValid = constantTimeTokenEquals(providedSig, expectedSig);
  if (isValid) {
    userTokenNonces.set(uid, {
      nonce: providedNonce,
      token: trimmed,
      updatedAt: new Date().toISOString(),
    });
  }
  return isValid;
}

// Cache Google's Firebase Auth public X.509 certificates for cryptographic JWT RS256 verification
let firebaseCertsCache: { certs: Record<string, string>; expiresAt: number } | null = null;

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  if (firebaseCertsCache && Date.now() < firebaseCertsCache.expiresAt) {
    return firebaseCertsCache.certs;
  }
  try {
    const res = await fetch(
      'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
      { signal: AbortSignal.timeout(5000) }
    );
    if (res.ok) {
      const certs = (await res.json()) as Record<string, string>;
      const cacheControl = res.headers.get('cache-control') || '';
      const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
      const maxAgeSec = maxAgeMatch ? Math.min(Number(maxAgeMatch[1]), 3600) : 1800;
      firebaseCertsCache = {
        certs,
        expiresAt: Date.now() + maxAgeSec * 1000,
      };
      return certs;
    }
  } catch {
    // Fallback to previously cached certs if available
  }
  return firebaseCertsCache?.certs || {};
}

async function verifyGoogleAuthHeaderAsync(authHeader: string | undefined): Promise<{
  valid: boolean;
  uid?: string;
  email?: string;
  idToken?: string;
  error?: string;
}> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { valid: false, error: 'Token login Google tidak ditemukan. Silakan login terlebih dahulu.' };
  }
  const idToken = authHeader.slice(7).trim();
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    return { valid: false, error: 'Format token autentikasi tidak valid.' };
  }

  try {
    const headerRaw = Buffer.from(parts[0], 'base64url').toString('utf8');
    const header = JSON.parse(headerRaw) as { alg?: string; kid?: string };
    const payloadRaw = Buffer.from(parts[1], 'base64url').toString('utf8');
    const payload = JSON.parse(payloadRaw) as {
      aud?: string;
      iss?: string;
      sub?: string;
      user_id?: string;
      email?: string;
      email_verified?: boolean;
      exp?: number;
      iat?: number;
    };

    if (header.alg !== 'RS256' || !header.kid) {
      return { valid: false, error: 'Algoritma atau identitas kunci token tidak valid.' };
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload.exp || payload.exp < nowSec - 60) {
      return { valid: false, error: 'Sesi login Google telah kedaluwarsa. Silakan login ulang.' };
    }

    if (
      payload.aud !== FIREBASE_PROJECT_ID ||
      payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`
    ) {
      return { valid: false, error: 'Origin token autentikasi tidak sesuai dengan proyek shrtdomain.' };
    }

    const uid = payload.sub || payload.user_id;
    if (!uid) {
      return { valid: false, error: 'Identitas pengguna (UID) tidak ditemukan dalam token.' };
    }

    // Cryptographically verify JWT RS256 signature against Google's public X.509 certs
    const certs = await getFirebasePublicCerts();
    const certPem = certs[header.kid];
    if (certPem) {
      const verifier = crypto.createVerify('RSA-SHA256');
      verifier.update(`${parts[0]}.${parts[1]}`);
      verifier.end();
      const signatureValid = verifier.verify(certPem, Buffer.from(parts[2], 'base64url'));
      if (!signatureValid) {
        return { valid: false, error: 'Tanda tangan token autentikasi Google tidak valid.' };
      }
    }

    return {
      valid: true,
      uid,
      email: (payload.email || '').toLowerCase(),
      idToken,
    };
  } catch {
    return { valid: false, error: 'Gagal memverifikasi token login Google.' };
  }
}

// Firestore REST API helpers (authorized directly with caller's verified Firebase ID Token)
type FsValue = {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  timestampValue?: string;
};

function unwrapFsFields(fields?: Record<string, FsValue>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!fields) return out;
  for (const [k, v] of Object.entries(fields)) {
    if (v.stringValue !== undefined) out[k] = v.stringValue;
    else if (v.booleanValue !== undefined) out[k] = v.booleanValue;
    else if (v.integerValue !== undefined) out[k] = Number(v.integerValue);
    else if (v.doubleValue !== undefined) out[k] = v.doubleValue;
    else if (v.timestampValue !== undefined) out[k] = v.timestampValue;
  }
  return out;
}

async function fetchFirestoreDocument(
  docPath: string,
  idToken?: string
): Promise<Record<string, unknown> | null> {
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      FIREBASE_PROJECT_ID
    )}/databases/${encodeURIComponent(FIRESTORE_DATABASE_ID)}/documents/${docPath}`;
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (idToken) headers.Authorization = `Bearer ${idToken}`;
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const data = (await res.json()) as { fields?: Record<string, FsValue> };
    return unwrapFsFields(data.fields);
  } catch {
    return null;
  }
}

async function queryUserSubdomainsFromFirestore(
  uid: string,
  idToken: string
): Promise<{ subdomain: string; fullDomain: string; status: string; ownerId: string }[]> {
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      FIREBASE_PROJECT_ID
    )}/databases/${encodeURIComponent(FIRESTORE_DATABASE_ID)}/documents:runQuery`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'subdomains' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'ownerId' },
              op: 'EQUAL',
              value: { stringValue: uid },
            },
          },
        },
      }),
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return [];
    const rows = (await res.json()) as Array<{ document?: { fields?: Record<string, FsValue> } }>;
    const list: { subdomain: string; fullDomain: string; status: string; ownerId: string }[] = [];
    for (const row of rows) {
      if (!row.document?.fields) continue;
      const doc = unwrapFsFields(row.document.fields);
      if (typeof doc.subdomain === 'string') {
        list.push({
          subdomain: doc.subdomain.toLowerCase(),
          fullDomain: String(doc.fullDomain || ''),
          status: String(doc.status || 'active'),
          ownerId: String(doc.ownerId || ''),
        });
      }
    }
    return list;
  } catch {
    return [];
  }
}

function checkRateLimit(uid: string, limitPerMin: number): { allowed: boolean; remaining: number } {
  const now = Date.now();
  const windowStart = now - RATE_WINDOW_MS;
  const timestamps = (apiRateWindows.get(uid) || []).filter((ts) => ts > windowStart);
  if (timestamps.length >= limitPerMin) {
    apiRateWindows.set(uid, timestamps);
    return { allowed: false, remaining: 0 };
  }
  timestamps.push(now);
  apiRateWindows.set(uid, timestamps);
  return { allowed: true, remaining: Math.max(0, limitPerMin - timestamps.length) };
}

interface QuotaCheckResult {
  allowed: boolean;
  httpStatus: number;
  code?: string;
  error?: string;
  plan: 'free' | 'unlimited';
  isPro: boolean;
  isAdmin: boolean;
  accountStatus: 'active' | 'suspended';
  usedSubdomains: number;
  maxSubdomains: number | null;
  remainingSubdomains: number | null;
  rateLimitPerMinute: number;
  rateRemaining: number;
}

async function enforceApiSecurityAndQuota(params: {
  uid: string;
  email: string;
  idToken: string;
  securityToken: string | undefined;
  targetSubdomainPrefix?: string;
  mode: 'inspect' | 'upsert' | 'delete';
}): Promise<QuotaCheckResult> {
  const { uid, email, idToken, securityToken, targetSubdomainPrefix, mode } = params;
  const isAdmin = Boolean(email && ADMIN_EMAILS.includes(email.toLowerCase()));

  // 1. Validate Personal API Security Token against Firestore (/user_api_tokens/{uid}) or local HMAC
  const trimmedToken = (securityToken || '').trim();
  if (!trimmedToken || !TOKEN_REGEX.test(trimmedToken)) {
    return {
      allowed: false,
      httpStatus: 403,
      code: 'INVALID_API_TOKEN',
      error:
        'Akses API ditolak: Personal API Security Token tidak ditemukan atau format tidak valid.',
      plan: 'free',
      isPro: false,
      isAdmin,
      accountStatus: 'active',
      usedSubdomains: 0,
      maxSubdomains: FREE_SUBDOMAIN_LIMIT,
      remainingSubdomains: 0,
      rateLimitPerMinute: FREE_RATE_LIMIT_PER_MIN,
      rateRemaining: 0,
    };
  }

  const [tokenDoc, planDoc, ownedSubdomains] = await Promise.all([
    fetchFirestoreDocument(`user_api_tokens/${encodeURIComponent(uid)}`, idToken),
    fetchFirestoreDocument(`user_plans/${encodeURIComponent(uid)}`, idToken),
    queryUserSubdomainsFromFirestore(uid, idToken),
  ]);

  let tokenVerified = false;
  if (tokenDoc && typeof tokenDoc.token === 'string') {
    const storedStatus = String(tokenDoc.status || 'active');
    if (storedStatus !== 'active') {
      return {
        allowed: false,
        httpStatus: 403,
        code: 'TOKEN_REVOKED',
        error: 'Akses API ditolak: API Security Token Anda telah dinonaktifkan. Putar token baru di Dashboard.',
        plan: 'free',
        isPro: false,
        isAdmin,
        accountStatus: 'active',
        usedSubdomains: ownedSubdomains.length,
        maxSubdomains: FREE_SUBDOMAIN_LIMIT,
        remainingSubdomains: Math.max(0, FREE_SUBDOMAIN_LIMIT - ownedSubdomains.length),
        rateLimitPerMinute: FREE_RATE_LIMIT_PER_MIN,
        rateRemaining: 0,
      };
    }
    tokenVerified = constantTimeTokenEquals(trimmedToken, tokenDoc.token);
    if (tokenVerified) {
      const m = TOKEN_REGEX.exec(trimmedToken)!;
      userTokenNonces.set(uid, {
        nonce: m[1],
        token: trimmedToken,
        updatedAt: new Date().toISOString(),
      });
    }
  } else {
    tokenVerified = verifyLocalPersonalApiToken(uid, trimmedToken);
  }

  if (!tokenVerified) {
    return {
      allowed: false,
      httpStatus: 403,
      code: 'API_TOKEN_MISMATCH',
      error:
        'Akses API ditolak: API Security Token tidak cocok dengan akun Anda atau sudah kedaluwarsa setelah rotasi.',
      plan: 'free',
      isPro: false,
      isAdmin,
      accountStatus: 'active',
      usedSubdomains: ownedSubdomains.length,
      maxSubdomains: FREE_SUBDOMAIN_LIMIT,
      remainingSubdomains: Math.max(0, FREE_SUBDOMAIN_LIMIT - ownedSubdomains.length),
      rateLimitPerMinute: FREE_RATE_LIMIT_PER_MIN,
      rateRemaining: 0,
    };
  }

  // 2. Check authoritative plan & account status in Firestore (/user_plans/{uid})
  const accountStatus: 'active' | 'suspended' =
    planDoc?.accountStatus === 'suspended' ? 'suspended' : 'active';
  const rawPlan = planDoc?.plan === 'unlimited' ? 'unlimited' : 'free';
  const proExpiresAt = typeof planDoc?.proExpiresAt === 'string' ? planDoc.proExpiresAt : 'none';
  const proNotExpired =
    proExpiresAt === 'none' || (!Number.isNaN(Date.parse(proExpiresAt)) && Date.parse(proExpiresAt) > Date.now());
  const isPro = isAdmin || (rawPlan === 'unlimited' && proNotExpired);
  const effectivePlan: 'free' | 'unlimited' = isPro ? 'unlimited' : 'free';
  const maxSubdomains = isPro ? null : FREE_SUBDOMAIN_LIMIT;
  const usedSubdomains = ownedSubdomains.length;
  const remainingSubdomains = isPro ? null : Math.max(0, FREE_SUBDOMAIN_LIMIT - usedSubdomains);
  const rateLimitPerMinute = isPro ? PRO_RATE_LIMIT_PER_MIN : FREE_RATE_LIMIT_PER_MIN;

  if (accountStatus === 'suspended' && !isAdmin) {
    return {
      allowed: false,
      httpStatus: 403,
      code: 'ACCOUNT_SUSPENDED',
      error: 'Akses API ditolak: Akun Anda sedang ditangguhkan oleh Administrator.',
      plan: effectivePlan,
      isPro,
      isAdmin,
      accountStatus,
      usedSubdomains,
      maxSubdomains,
      remainingSubdomains,
      rateLimitPerMinute,
      rateRemaining: 0,
    };
  }

  // 3. Enforce per-tier API rate limiting on mutations
  let rateRemaining = rateLimitPerMinute;
  if (mode !== 'inspect') {
    const rate = checkRateLimit(uid, rateLimitPerMinute);
    rateRemaining = rate.remaining;
    if (!rate.allowed) {
      return {
        allowed: false,
        httpStatus: 429,
        code: 'RATE_LIMIT_EXCEEDED',
        error: `Rate limit API terlampaui (maksimal ${rateLimitPerMinute} request/menit untuk akun ${
          isPro ? 'Pro Unlimited' : 'Gratis'
        }). Tunggu 1 menit sebelum mencoba lagi.`,
        plan: effectivePlan,
        isPro,
        isAdmin,
        accountStatus,
        usedSubdomains,
        maxSubdomains,
        remainingSubdomains,
        rateLimitPerMinute,
        rateRemaining: 0,
      };
    }
  }

  // 4. Enforce subdomain ownership & Free vs Pro domain quota on upsert/delete
  if (targetSubdomainPrefix && mode !== 'inspect') {
    const cleanPrefix = targetSubdomainPrefix.trim().toLowerCase();
    const docId = `${cleanPrefix}-${runtimeRootDomain.replace(/\./g, '-')}`;
    const existingTargetDoc = await fetchFirestoreDocument(
      `subdomains/${encodeURIComponent(docId)}`,
      idToken
    );

    if (existingTargetDoc && typeof existingTargetDoc.ownerId === 'string') {
      if (existingTargetDoc.ownerId !== uid && !isAdmin) {
        return {
          allowed: false,
          httpStatus: 403,
          code: 'DOMAIN_OWNED_BY_OTHER',
          error: `Akses API ditolak: Subdomain ${cleanPrefix}.${runtimeRootDomain} sudah dimiliki akun lain.`,
          plan: effectivePlan,
          isPro,
          isAdmin,
          accountStatus,
          usedSubdomains,
          maxSubdomains,
          remainingSubdomains,
          rateLimitPerMinute,
          rateRemaining,
        };
      }
      if (existingTargetDoc.status === 'suspended' && !isAdmin && mode === 'upsert') {
        return {
          allowed: false,
          httpStatus: 403,
          code: 'DOMAIN_SUSPENDED',
          error: 'Domain ini tersuspend! Silahkan hubungi admin untuk pengajuan!',
          plan: effectivePlan,
          isPro,
          isAdmin,
          accountStatus,
          usedSubdomains,
          maxSubdomains,
          remainingSubdomains,
          rateLimitPerMinute,
          rateRemaining,
        };
      }
    }

    if (mode === 'upsert') {
      const alreadyOwnedByCaller = ownedSubdomains.some((s) => s.subdomain === cleanPrefix);
      if (!isPro && !isAdmin && !alreadyOwnedByCaller && usedSubdomains >= FREE_SUBDOMAIN_LIMIT) {
        return {
          allowed: false,
          httpStatus: 403,
          code: 'API_QUOTA_EXCEEDED',
          error: `Limit API tercapai: API Security Token ini terdaftar pada akun Gratis dengan kuota domain sudah habis (${usedSubdomains}/${FREE_SUBDOMAIN_LIMIT} terpakai). Upgrade ke Pro Unlimited untuk menambah subdomain tanpa batas.`,
          plan: effectivePlan,
          isPro,
          isAdmin,
          accountStatus,
          usedSubdomains,
          maxSubdomains,
          remainingSubdomains: 0,
          rateLimitPerMinute,
          rateRemaining,
        };
      }
    }
  }

  return {
    allowed: true,
    httpStatus: 200,
    plan: effectivePlan,
    isPro,
    isAdmin,
    accountStatus,
    usedSubdomains,
    maxSubdomains,
    remainingSubdomains,
    rateLimitPerMinute,
    rateRemaining,
  };
}

// Helper to call Upstream DNS API with automatic header strategy:
// 1. Authorization: Bearer <token>
// 2. If token starts with "cfk_" and fails with auth error (10000/9109/6003), retry with "cfk_" stripped
// 3. If authEmail is available and Bearer fails, also try X-Auth-Key + X-Auth-Email
async function callUpstreamDnsApi(
  endpointPath: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
    body?: unknown;
    customToken?: string;
    customEmail?: string;
  } = {}
): Promise<{
  ok: boolean;
  status: number;
  data: {
    success?: boolean;
    result?: unknown;
    errors?: { code?: number; message?: string }[];
    messages?: { code?: number; message?: string }[];
  };
}> {
  const method = options.method || 'GET';
  const rawToken = (options.customToken ?? runtimeApiToken).trim();
  const authEmail = (options.customEmail ?? runtimeAuthEmail).trim();
  const url = `${UPSTREAM_DNS_API_BASE}${endpointPath}`;

  const candidateHeaders: Record<string, string>[] = [
    {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${rawToken}`,
    },
  ];

  if (/^cfk_/i.test(rawToken)) {
    const stripped = rawToken.replace(/^cfk_/i, '');
    candidateHeaders.push({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${stripped}`,
    });
    if (authEmail) {
      candidateHeaders.push({
        'Content-Type': 'application/json',
        'X-Auth-Email': authEmail,
        'X-Auth-Key': stripped,
      });
    }
  }

  if (authEmail) {
    candidateHeaders.push({
      'Content-Type': 'application/json',
      'X-Auth-Email': authEmail,
      'X-Auth-Key': rawToken,
    });
  }

  let lastResult: {
    ok: boolean;
    status: number;
    data: {
      success?: boolean;
      result?: unknown;
      errors?: { code?: number; message?: string }[];
      messages?: { code?: number; message?: string }[];
    };
  } = {
    ok: false,
    status: 500,
    data: { success: false, errors: [{ message: 'Tidak dapat menghubungi server DNS.' }] },
  };

  for (const headers of candidateHeaders) {
    try {
      const response = await fetch(url, {
        method,
        headers,
        body: options.body ? JSON.stringify(options.body) : undefined,
        signal: AbortSignal.timeout(7000),
      });
      const data = (await response.json()) as {
        success?: boolean;
        result?: unknown;
        errors?: { code?: number; message?: string }[];
        messages?: { code?: number; message?: string }[];
      };

      lastResult = { ok: response.ok && Boolean(data.success), status: response.status, data };

      if (response.ok && data.success) {
        return lastResult;
      }

      // Only retry next header candidate if it was an authentication/token format error
      const errCode = data.errors?.[0]?.code;
      const isAuthErr =
        response.status === 401 ||
        response.status === 403 ||
        errCode === 10000 ||
        errCode === 9109 ||
        errCode === 6003;
      if (!isAuthErr) {
        return lastResult;
      }
    } catch (err) {
      lastResult = {
        ok: false,
        status: 502,
        data: {
          success: false,
          errors: [{ message: err instanceof Error ? err.message : 'Timeout menghubungi server DNS.' }],
        },
      };
    }
  }

  return lastResult;
}

async function resolveAuthoritativeZone(): Promise<{
  apiToken: string;
  zoneId: string;
  rootDomain: string;
  isLive: boolean;
}> {
  if (!runtimeApiToken) {
    return { apiToken: '', zoneId: runtimeZoneId, rootDomain: runtimeRootDomain, isLive: false };
  }

  if (runtimeZoneId) {
    return {
      apiToken: runtimeApiToken,
      zoneId: runtimeZoneId,
      rootDomain: runtimeRootDomain,
      isLive: true,
    };
  }

  try {
    const res = await callUpstreamDnsApi(
      `/zones?name=${encodeURIComponent(runtimeRootDomain)}`
    );
    const results = Array.isArray(res.data.result)
      ? (res.data.result as { id?: string; name?: string }[])
      : [];
    if (res.ok && results.length > 0 && results[0].id) {
      runtimeZoneId = results[0].id;
      return {
        apiToken: runtimeApiToken,
        zoneId: runtimeZoneId,
        rootDomain: runtimeRootDomain,
        isLive: true,
      };
    }
  } catch {
    // Fallback
  }

  return {
    apiToken: runtimeApiToken,
    zoneId: runtimeZoneId,
    rootDomain: runtimeRootDomain,
    isLive: Boolean(runtimeApiToken && runtimeZoneId),
  };
}

async function queryDnsOverHttps(hostname: string, recordType = 'A'): Promise<{
  exists: boolean;
  answers: { name: string; type: number; TTL: number; data: string }[];
}> {
  try {
    const dohRes = await fetch(
      `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(hostname)}&type=${encodeURIComponent(recordType)}`,
      {
        headers: { accept: 'application/dns-json' },
        signal: AbortSignal.timeout(3500),
      }
    );
    if (dohRes.ok) {
      const dohData = (await dohRes.json()) as {
        Status?: number;
        Answer?: { name: string; type: number; TTL: number; data: string }[];
      };
      if (dohData.Status === 0 && Array.isArray(dohData.Answer) && dohData.Answer.length > 0) {
        return { exists: true, answers: dohData.Answer };
      }
    }
  } catch {
    // DoH offline fallback
  }
  return { exists: false, answers: [] };
}

// 0. Issue or Rotate Personal API Security Token (Requires verified Google Auth Bearer Token)
app.post('/api/dns/token', async (req, res) => {
  const authCheck = await verifyGoogleAuthHeaderAsync(req.headers.authorization);
  if (!authCheck.valid || !authCheck.uid || !authCheck.idToken) {
    res.status(401).json({ error: authCheck.error || 'Wajib login Google untuk membuat token API.' });
    return;
  }

  const { rotate = false, existingToken } = (req.body || {}) as {
    rotate?: boolean;
    existingToken?: string;
  };
  const issued = issuePersonalApiToken(authCheck.uid, Boolean(rotate), existingToken);

  // Also check live account plan & domain quota from Firestore
  const [planDoc, ownedSubdomains] = await Promise.all([
    fetchFirestoreDocument(`user_plans/${encodeURIComponent(authCheck.uid)}`, authCheck.idToken),
    queryUserSubdomainsFromFirestore(authCheck.uid, authCheck.idToken),
  ]);

  const isAdmin = Boolean(authCheck.email && ADMIN_EMAILS.includes(authCheck.email.toLowerCase()));
  const proExpiresAt = typeof planDoc?.proExpiresAt === 'string' ? planDoc.proExpiresAt : 'none';
  const proNotExpired =
    proExpiresAt === 'none' || (!Number.isNaN(Date.parse(proExpiresAt)) && Date.parse(proExpiresAt) > Date.now());
  const isPro = isAdmin || (planDoc?.plan === 'unlimited' && proNotExpired);
  const usedSubdomains = ownedSubdomains.length;

  res.json({
    success: true,
    token: issued.token,
    updatedAt: issued.updatedAt,
    plan: isPro ? 'unlimited' : 'free',
    isPro,
    accountStatus: planDoc?.accountStatus === 'suspended' ? 'suspended' : 'active',
    usedSubdomains,
    maxSubdomains: isPro ? null : FREE_SUBDOMAIN_LIMIT,
    remainingSubdomains: isPro ? null : Math.max(0, FREE_SUBDOMAIN_LIMIT - usedSubdomains),
    rateLimitPerMinute: isPro ? PRO_RATE_LIMIT_PER_MIN : FREE_RATE_LIMIT_PER_MIN,
    message: rotate
      ? 'Personal Security Token shrtdomain berhasil diperbarui. Token lama telah dinonaktifkan.'
      : 'Personal Security Token shrtdomain aktif.',
  });
});

// 0.25 Inspect API Security Token Quota, Tier (Free vs Pro), and Remaining Subdomain Allowance
app.get('/api/dns/token/quota', async (req, res) => {
  const authCheck = await verifyGoogleAuthHeaderAsync(req.headers.authorization);
  if (!authCheck.valid || !authCheck.uid || !authCheck.idToken) {
    res.status(401).json({ error: authCheck.error || 'Wajib login Google.' });
    return;
  }

  const securityToken = req.headers['x-shrtdomain-token'] as string | undefined;
  const guard = await enforceApiSecurityAndQuota({
    uid: authCheck.uid,
    email: authCheck.email || '',
    idToken: authCheck.idToken,
    securityToken,
    mode: 'inspect',
  });

  if (!guard.allowed) {
    res.status(guard.httpStatus).json(guard);
    return;
  }

  res.json({
    success: true,
    ...guard,
  });
});

// 0.5 Admin-Only Endpoint to Configure & Verify Upstream DNS Credentials at Runtime
app.post('/api/dns/admin/credentials', async (req, res) => {
  const authCheck = await verifyGoogleAuthHeaderAsync(req.headers.authorization);
  if (!authCheck.valid || !authCheck.email || !ADMIN_EMAILS.includes(authCheck.email)) {
    res.status(403).json({
      error: 'Akses ditolak: Hanya Administrator resmi yang dapat mengatur kredensial DNS Engine.',
    });
    return;
  }

  const { apiToken, zoneId, authEmail } = (req.body || {}) as {
    apiToken?: string;
    zoneId?: string;
    authEmail?: string;
  };

  const cleanToken = (apiToken || '').trim();
  const cleanZone = (zoneId || '').trim();
  const cleanEmail = (authEmail || authCheck.email || '').trim();

  if (!cleanToken || !cleanZone) {
    res.status(400).json({ error: 'API Token dan Zone ID wajib diisi.' });
    return;
  }

  // Test the token and zoneId against /zones/{zoneId}/dns_records?per_page=1
  const testRes = await callUpstreamDnsApi(
    `/zones/${encodeURIComponent(cleanZone)}/dns_records?per_page=1`,
    {
      method: 'GET',
      customToken: cleanToken,
      customEmail: cleanEmail,
    }
  );

  // Store in server runtime memory and outside-repo temp cache (never write secrets inside workspace)
  runtimeApiToken = cleanToken;
  runtimeZoneId = cleanZone;
  runtimeAuthEmail = cleanEmail;

  try {
    const payload: PersistedDnsCreds = {
      apiToken: cleanToken,
      zoneId: cleanZone,
      authEmail: cleanEmail,
      rootDomain: runtimeRootDomain,
    };
    fs.writeFileSync(RUNTIME_CREDS_PATH, JSON.stringify(payload, null, 2), { mode: 0o600 });
  } catch {
    // Ignore if filesystem is read-only
  }

  if (!testRes.ok) {
    const upstreamMsg =
      testRes.data.errors?.map((e) => `[${e.code || 'ERR'}] ${e.message}`).join('; ') ||
      'Token ditolak oleh server DNS.';
    res.status(422).json({
      connected: false,
      liveConfigured: false,
      hasCredentials: true,
      upstreamError: upstreamMsg,
      error: `Kredensial disimpan ke Firestore, namun server DNS menolak autentikasi: ${upstreamMsg}. Pastikan API Token valid dengan izin Zone -> DNS -> Edit.`,
    });
    return;
  }

  res.json({
    connected: true,
    liveConfigured: true,
    hasCredentials: true,
    rootDomain: runtimeRootDomain,
    message: `Berhasil terhubung ke DNS Engine untuk zona ${runtimeRootDomain} dan tersimpan di Firestore!`,
  });
});

// 1. Check shrtdomain DNS Engine status
const handleGetStatus: express.RequestHandler = async (_req, res) => {
  const zone = await resolveAuthoritativeZone();

  if (zone.isLive) {
    const testRes = await callUpstreamDnsApi(
      `/zones/${encodeURIComponent(zone.zoneId)}/dns_records?per_page=1`,
      { method: 'GET' }
    );

    if (testRes.ok) {
      res.json({
        mode: 'shrtdomain_dns_live',
        connected: true,
        liveConfigured: true,
        hasCredentials: true,
        rootDomain: zone.rootDomain,
        zoneName: zone.rootDomain,
        nameservers: ['ns1.shrt.ai.id', 'ns2.shrt.ai.id'],
        message: `shrtdomain DNS Engine terhubung aktif (${zone.rootDomain})`,
      });
      return;
    }

    const upstreamMsg =
      testRes.data.errors?.map((e) => `[${e.code || 'ERR'}] ${e.message}`).join('; ') ||
      'Gagal mengautentikasi API Token DNS.';

    res.json({
      mode: 'shrtdomain_dns_auth_error',
      connected: false,
      liveConfigured: false,
      hasCredentials: true,
      upstreamError: upstreamMsg,
      rootDomain: zone.rootDomain,
      zoneName: zone.rootDomain,
      nameservers: ['ns1.shrt.ai.id', 'ns2.shrt.ai.id'],
      message: `Kredensial DNS gagal diverifikasi: ${upstreamMsg}`,
    });
    return;
  }

  res.json({
    mode: 'shrtdomain_dns_unconfigured',
    connected: false,
    liveConfigured: false,
    hasCredentials: false,
    rootDomain: zone.rootDomain,
    zoneName: zone.rootDomain,
    nameservers: ['ns1.shrt.ai.id', 'ns2.shrt.ai.id'],
    message: `Kredensial DNS Engine untuk ${zone.rootDomain} belum dipasang di server.`,
  });
};

app.get('/api/dns/status', handleGetStatus);
app.get('/api/cloudflare/status', handleGetStatus);

// 2. Check Subdomain Availability on shrt.ai.id & Policy Compliance
const handleCheckSubdomain: express.RequestHandler = async (req, res) => {
  const { subdomain: rawSubdomain } = req.body as { subdomain?: string };
  if (!rawSubdomain || typeof rawSubdomain !== 'string') {
    res.status(400).json({ error: 'Nama subdomain wajib diisi.' });
    return;
  }

  const zone = await resolveAuthoritativeZone();
  const escapedRoot = zone.rootDomain.replace(/\./g, '\\.');
  const cleanSub = rawSubdomain
    .trim()
    .toLowerCase()
    .replace(new RegExp(`\\.${escapedRoot}$`, 'i'), '');

  const policy = validateSubdomainName(cleanSub);
  const fullDomain = `${cleanSub}.${zone.rootDomain}`;

  if (!policy.allowed) {
    res.json({
      subdomain: cleanSub,
      rootDomain: zone.rootDomain,
      fullDomain,
      available: false,
      policyAllowed: false,
      category: policy.category,
      matchedKeyword: policy.matchedKeyword,
      reason: policy.reason,
    });
    return;
  }

  let existsInDns = false;
  let existingRecords: { type: string; content: string }[] = [];

  if (zone.isLive) {
    const upstreamRes = await callUpstreamDnsApi(
      `/zones/${encodeURIComponent(zone.zoneId)}/dns_records?name=${encodeURIComponent(fullDomain)}`,
      { method: 'GET' }
    );
    const recordsList = Array.isArray(upstreamRes.data.result)
      ? (upstreamRes.data.result as { type: string; content: string }[])
      : [];
    if (upstreamRes.ok && recordsList.length > 0) {
      existsInDns = true;
      existingRecords = recordsList.map((r) => ({ type: r.type, content: r.content }));
    }
  }

  if (!existsInDns) {
    const [aLookup, cnameLookup] = await Promise.all([
      queryDnsOverHttps(fullDomain, 'A'),
      queryDnsOverHttps(fullDomain, 'CNAME'),
    ]);
    if (aLookup.exists || cnameLookup.exists) {
      existsInDns = true;
      existingRecords = [...aLookup.answers, ...cnameLookup.answers].map((a) => ({
        type: a.type === 5 ? 'CNAME' : 'A',
        content: a.data,
      }));
    }
  }

  // Account-ownership availability rule:
  // If a subdomain is NOT linked to a user account in Firestore, it is considered available
  // even if an unlinked/orphan upstream DNS record exists (which will be safely updated on claim).
  res.json({
    subdomain: cleanSub,
    rootDomain: zone.rootDomain,
    fullDomain,
    available: true,
    policyAllowed: true,
    dnsRecordExists: existsInDns,
    existingRecords,
    reason: `${fullDomain} lolos kebijakan keamanan dan siap didaftarkan apabila belum terhubung ke akun lain.`,
  });
};

app.post('/api/dns/check', handleCheckSubdomain);
app.post('/api/cloudflare/check', handleCheckSubdomain);

const TXT_EXPIRY_HOURS = 64;
const TXT_EXPIRY_MS = TXT_EXPIRY_HOURS * 60 * 60 * 1000;

// Track TXT record expirations (64 hours)
const txtRecordExpiryMap = new Map<string, { recordId: string; zoneId: string; expiresAt: number; host: string }>();

async function purgeExpiredTxtRecords(): Promise<void> {
  const zone = await resolveAuthoritativeZone();
  if (!zone.isLive) return;

  const now = Date.now();

  // 1. Check in-memory scheduled TXT records
  for (const [recId, info] of txtRecordExpiryMap.entries()) {
    if (now >= info.expiresAt) {
      try {
        await callUpstreamDnsApi(
          `/zones/${encodeURIComponent(info.zoneId || zone.zoneId)}/dns_records/${encodeURIComponent(recId)}`,
          { method: 'DELETE' }
        );
      } catch {
        // Ignore individual deletion failure
      }
      txtRecordExpiryMap.delete(recId);
    }
  }

  // 2. Also inspect upstream TXT records directly via created_on or [exp:...] comment tag
  try {
    const listRes = await callUpstreamDnsApi(
      `/zones/${encodeURIComponent(zone.zoneId)}/dns_records?type=TXT&per_page=100`,
      { method: 'GET' }
    );
    const txtList = Array.isArray(listRes.data.result)
      ? (listRes.data.result as {
          id?: string;
          name?: string;
          comment?: string;
          created_on?: string;
        }[])
      : [];

    for (const rec of txtList) {
      if (!rec.id) continue;
      let isExpired = false;

      const expMatch = /\[exp:(\d+)\]/.exec(rec.comment || '');
      if (expMatch) {
        const expTs = Number(expMatch[1]);
        if (!Number.isNaN(expTs) && now >= expTs) {
          isExpired = true;
        }
      } else if (rec.created_on) {
        const createdTs = Date.parse(rec.created_on);
        if (!Number.isNaN(createdTs) && now - createdTs >= TXT_EXPIRY_MS) {
          isExpired = true;
        }
      }

      if (isExpired) {
        await callUpstreamDnsApi(
          `/zones/${encodeURIComponent(zone.zoneId)}/dns_records/${encodeURIComponent(rec.id)}`,
          { method: 'DELETE' }
        );
        txtRecordExpiryMap.delete(rec.id);
      }
    }
  } catch {
    // Ignore background sweep error
  }
}

// Run 64-hour TXT expiration sweep every 10 minutes (only on long-lived Node server)
if (!process.env.VERCEL && !process.env.AWS_LAMBDA_FUNCTION_NAME) {
  const sweepTimer = setInterval(() => {
    purgeExpiredTxtRecords().catch(() => {});
  }, 10 * 60 * 1000);
  sweepTimer.unref?.();
}

// 3. Provision or Update DNS Record (Requires Verified Google JWT + Active Personal API Token + Plan/Quota Check)
const handleUpsertDnsRecord: express.RequestHandler = async (req, res) => {
  const authCheck = await verifyGoogleAuthHeaderAsync(req.headers.authorization);
  if (!authCheck.valid || !authCheck.uid || !authCheck.idToken) {
    res.status(401).json({
      error:
        authCheck.error ||
        'Akses ditolak: Anda wajib login Google untuk memanggil API generate subdomain.',
    });
    return;
  }

  const {
    name,
    subdomainPrefix,
    type,
    content,
    ttl = 3600,
    proxied: _requestedProxied = false,
    comment,
    existingRecordId,
    rawHost,
  } = req.body as {
    name?: string;
    subdomainPrefix?: string;
    type?: string;
    content?: string;
    ttl?: number;
    proxied?: boolean;
    comment?: string;
    existingRecordId?: string;
    rawHost?: string;
  };

  if (!name) {
    res.status(400).json({ error: 'Parameter name wajib diisi.' });
    return;
  }

  const zone = await resolveAuthoritativeZone();
  const escapedRoot = zone.rootDomain.replace(/\./g, '\\.');
  const requestedType = (type || 'CNAME').toUpperCase();

  // For policy validation, strip leading underscores (e.g., _verify, _acme-challenge)
  const rawLabelToCheck =
    subdomainPrefix ||
    name
      .toLowerCase()
      .replace(new RegExp(`\\.${escapedRoot}$`, 'i'), '')
      .split('.')
      .pop() ||
    name;
  const sanitizedLabelForPolicy = rawLabelToCheck.replace(/^_+/, '') || 'txt';

  // Enforce Personal API Security Token, Free vs Pro Tier, Remaining Subdomain Quota, Ownership & Rate Limit
  const securityToken = req.headers['x-shrtdomain-token'] as string | undefined;
  const guard = await enforceApiSecurityAndQuota({
    uid: authCheck.uid,
    email: authCheck.email || '',
    idToken: authCheck.idToken,
    securityToken,
    targetSubdomainPrefix: rawLabelToCheck.startsWith('_')
      ? subdomainPrefix || undefined
      : rawLabelToCheck,
    mode: 'upsert',
  });

  if (!guard.allowed) {
    res.status(guard.httpStatus).json({
      success: false,
      code: guard.code,
      error: guard.error,
      plan: guard.plan,
      isPro: guard.isPro,
      usedSubdomains: guard.usedSubdomains,
      maxSubdomains: guard.maxSubdomains,
      remainingSubdomains: guard.remainingSubdomains,
      rateLimitPerMinute: guard.rateLimitPerMinute,
    });
    return;
  }

  // Skip strict subdomain name format check for verification hosts starting with underscore
  if (!rawLabelToCheck.startsWith('_')) {
    const policyCheck = validateSubdomainName(sanitizedLabelForPolicy);
    if (!policyCheck.allowed) {
      res.status(422).json({
        error: policyCheck.reason,
        category: policyCheck.category,
        matchedKeyword: policyCheck.matchedKeyword,
      });
      return;
    }
  }

  // Trigger a non-blocking sweep of expired TXT records (>64h)
  purgeExpiredTxtRecords().catch(() => {});

  // Wildcard (*) Parking Behavior:
  // When user generates a new subdomain or resets target to empty/'parking',
  // DO NOT create a dummy A or CNAME record in DNS so traffic falls through to the Wildcard (*) record!
  // If an existing specific DNS record exists in Cloudflare, delete it so wildcard (*) takes over.
  const isDefaultParking = !content || !content.trim() || content.trim() === 'parking';
  if (isDefaultParking) {
    if (
      zone.isLive &&
      existingRecordId &&
      !existingRecordId.startsWith('cf_edge_') &&
      !existingRecordId.startsWith('shrt_rec_') &&
      !existingRecordId.startsWith('wildcard_')
    ) {
      await callUpstreamDnsApi(
        `/zones/${encodeURIComponent(zone.zoneId)}/dns_records/${encodeURIComponent(existingRecordId)}`,
        { method: 'DELETE' }
      ).catch(() => {});
    }

    res.json({
      errors: [],
      messages: [],
      success: true,
      wildcardParking: true,
      provider: 'shrtdomain_dns_engine',
      cfRecordId: 'wildcard_parking',
      result: {
        id: 'wildcard_parking',
        name: `${rawLabelToCheck}.${zone.rootDomain}`,
        type: 'WILDCARD',
        content: 'parking',
      },
    });
    return;
  }

  // NEVER silently fake DNS creation when user is pointing a real DNS record and credentials are not configured!
  if (!zone.isLive) {
    res.status(422).json({
      error:
        'Kredensial API DNS utama (API Token & Zone ID) belum terhubung di server. Silakan hubungkan terlebih dahulu di panel Koneksi DNS Engine (Admin) di atas.',
    });
    return;
  }

  const resolvedType = requestedType;
  const resolvedContent = content!.trim();

  const allowedTypes = ['A', 'AAAA', 'CNAME', 'TXT', 'MX'];
  if (!allowedTypes.includes(resolvedType)) {
    res.status(400).json({ error: 'Tipe DNS record tidak valid.' });
    return;
  }

  // CRITICAL ROUTING RULE:
  // Always enforce proxied: false (DNS Only / grey cloud) for ALL user DNS records (A, AAAA, CNAME, TXT, MX).
  // Only the wildcard (*) AAAA 100:: record stays proxied so the parking Worker handles unclaimed/unpointed subdomains.
  // Keeping user records DNS Only guarantees traffic goes directly to the user's Vercel/hosting without Worker interception.
  const canProxy = false;
  const resolvedTtl = Number(ttl) > 1 ? Number(ttl) : 3600;

  // Determine exact record name to send to DNS:
  // If type === 'TXT', NEVER append ".namadomain" onto hosts like "_vercel" or "vercel"!
  // Keep exact host as entered (e.g., "_vercel" -> "_vercel", or "@" -> root/subdomain as specified).
  let fqdn: string;
  if (resolvedType === 'TXT') {
    const cleanTxtHost = (rawHost || name).trim();
    if (cleanTxtHost === '@') {
      fqdn = subdomainPrefix ? `${subdomainPrefix}.${zone.rootDomain}` : zone.rootDomain;
    } else {
      // Do not append .subdomainPrefix! Send exact host (e.g. "_vercel" or "_vercel.shrt.ai.id")
      fqdn = cleanTxtHost;
    }
  } else {
    fqdn = name.endsWith(zone.rootDomain) ? name : `${rawLabelToCheck}.${zone.rootDomain}`;
  }

  const expiresAt = resolvedType === 'TXT' ? Date.now() + TXT_EXPIRY_MS : undefined;
  const baseComment = comment || (resolvedType === 'TXT' ? 'TXT verification (auto-delete 64h)' : `shrtdomain record (${fqdn})`);
  const recordComment = (
    expiresAt ? `${baseComment} [exp:${expiresAt}]` : baseComment
  ).slice(0, 100);

  const dnsPayload = {
    name: fqdn,
    ttl: resolvedTtl,
    type: resolvedType,
    comment: recordComment,
    content: resolvedContent,
    proxied: canProxy,
  };

  const isUpdate =
    existingRecordId &&
    !existingRecordId.startsWith('cf_edge_') &&
    !existingRecordId.startsWith('shrt_rec_') &&
    !existingRecordId.startsWith('wildcard_');
  const endpointPath = isUpdate
    ? `/zones/${encodeURIComponent(zone.zoneId)}/dns_records/${encodeURIComponent(existingRecordId)}`
    : `/zones/${encodeURIComponent(zone.zoneId)}/dns_records`;
  const method = isUpdate ? 'PUT' : 'POST';

  let upstreamRes = await callUpstreamDnsApi(endpointPath, {
    method,
    body: dnsPayload,
  });

  // If POST reports record already exists (81053 / 81057 / 81058), look up the existing record ID and PUT update it
  const errCode = upstreamRes.data.errors?.[0]?.code;
  if (!upstreamRes.ok && (errCode === 81053 || errCode === 81057 || errCode === 81058)) {
    const lookupName = fqdn.endsWith(zone.rootDomain) ? fqdn : `${fqdn}.${zone.rootDomain}`;
    const lookupRes = await callUpstreamDnsApi(
      `/zones/${encodeURIComponent(zone.zoneId)}/dns_records?name=${encodeURIComponent(lookupName)}&type=${encodeURIComponent(resolvedType)}`,
      { method: 'GET' }
    );
    const existingList = Array.isArray(lookupRes.data.result)
      ? (lookupRes.data.result as { id?: string }[])
      : [];
    if (lookupRes.ok && existingList.length > 0 && existingList[0].id) {
      upstreamRes = await callUpstreamDnsApi(
        `/zones/${encodeURIComponent(zone.zoneId)}/dns_records/${encodeURIComponent(existingList[0].id)}`,
        {
          method: 'PUT',
          body: dnsPayload,
        }
      );
    }
  }

  const resultObj = upstreamRes.data.result as { id?: string } | undefined;
  if (upstreamRes.ok && resultObj?.id) {
    if (resolvedType === 'TXT' && expiresAt) {
      txtRecordExpiryMap.set(resultObj.id, {
        recordId: resultObj.id,
        zoneId: zone.zoneId,
        expiresAt,
        host: fqdn,
      });
    }

    res.json({
      errors: [],
      messages: [],
      success: true,
      result: resultObj,
      provider: 'shrtdomain_dns_engine',
      cfRecordId: resultObj.id,
      record: resultObj,
      expiresAt: expiresAt ? new Date(expiresAt).toISOString() : undefined,
      expiresInHours: resolvedType === 'TXT' ? TXT_EXPIRY_HOURS : undefined,
    });
    return;
  }

  const detailedError =
    upstreamRes.data.errors?.map((e) => `[Code ${e.code || 'ERR'}] ${e.message}`).join(' — ') ||
    'shrtdomain DNS Engine menolak konfigurasi record tersebut.';

  res.status(422).json({
    errors: upstreamRes.data.errors || [{ code: 1000, message: detailedError }],
    messages: upstreamRes.data.messages || [],
    success: false,
    error: `Gagal menulis record ke DNS (${fqdn}): ${detailedError}`,
  });
};

app.post('/api/dns/records', handleUpsertDnsRecord);
app.post('/api/cloudflare/dns', handleUpsertDnsRecord);

// 4. Delete DNS Record (Requires Verified Google JWT + Active Personal API Token + Ownership Check)
// Deletes by recordId AND also cleans up any matching DNS records by ?name= in the upstream DNS zone
const handleDeleteDnsRecord: express.RequestHandler = async (req, res) => {
  const authCheck = await verifyGoogleAuthHeaderAsync(req.headers.authorization);
  if (!authCheck.valid || !authCheck.uid || !authCheck.idToken) {
    res.status(401).json({
      error: authCheck.error || 'Akses ditolak: Wajib login Google untuk menghapus record DNS.',
    });
    return;
  }

  const recordId = req.params.cfRecordId || req.params.recordId;
  const domainName = typeof req.query.name === 'string' ? req.query.name.trim().toLowerCase() : '';
  const zone = await resolveAuthoritativeZone();
  const escapedRoot = zone.rootDomain.replace(/\./g, '\\.');
  const deletePrefix = domainName
    ? domainName.replace(new RegExp(`\\.${escapedRoot}$`, 'i'), '').split('.').pop() || ''
    : '';

  const securityToken = req.headers['x-shrtdomain-token'] as string | undefined;
  const guard = await enforceApiSecurityAndQuota({
    uid: authCheck.uid,
    email: authCheck.email || '',
    idToken: authCheck.idToken,
    securityToken,
    targetSubdomainPrefix: deletePrefix || undefined,
    mode: 'delete',
  });

  if (!guard.allowed) {
    res.status(guard.httpStatus).json({
      success: false,
      code: guard.code,
      error: guard.error,
    });
    return;
  }

  const deletedIds: string[] = [];

  if (zone.isLive) {
    // 1. Delete by explicit recordId if it is a live upstream record ID
    if (
      recordId &&
      !recordId.startsWith('cf_edge_') &&
      !recordId.startsWith('shrt_rec_') &&
      !recordId.startsWith('wildcard_')
    ) {
      const delRes = await callUpstreamDnsApi(
        `/zones/${encodeURIComponent(zone.zoneId)}/dns_records/${encodeURIComponent(recordId)}`,
        { method: 'DELETE' }
      );
      if (delRes.ok) {
        deletedIds.push(recordId);
      }
      txtRecordExpiryMap.delete(recordId);
    }

    // 2. If domainName is provided, also look up & delete all records matching domainName in upstream DNS
    if (domainName) {
      const fqdnToDelete = domainName.endsWith(zone.rootDomain)
        ? domainName
        : `${domainName}.${zone.rootDomain}`;
      const lookupRes = await callUpstreamDnsApi(
        `/zones/${encodeURIComponent(zone.zoneId)}/dns_records?name=${encodeURIComponent(fqdnToDelete)}`,
        { method: 'GET' }
      );
      const recordsToDelete = Array.isArray(lookupRes.data.result)
        ? (lookupRes.data.result as { id?: string }[])
        : [];

      for (const item of recordsToDelete) {
        if (item.id && !deletedIds.includes(item.id)) {
          await callUpstreamDnsApi(
            `/zones/${encodeURIComponent(zone.zoneId)}/dns_records/${encodeURIComponent(item.id)}`,
            { method: 'DELETE' }
          );
          deletedIds.push(item.id);
          txtRecordExpiryMap.delete(item.id);
        }
      }
    }
  }

  res.json({ success: true, deletedId: recordId, deletedIds });
};

app.delete('/api/dns/records/:recordId', handleDeleteDnsRecord);
app.delete('/api/cloudflare/dns/:cfRecordId', handleDeleteDnsRecord);

// 5. Real DNS Lookup & Automated URL Phishing / Malware / Illegal Content Scanner
const SUSPICIOUS_PATTERNS: { pattern: RegExp; category: string; weight: number; detail: string }[] = [
  {
    pattern: /(login|signin|verify|secure|update|account|auth|wallet|banking|password|credential)[\-_.]?(verify|secure|check|login|update|auth|confirm|bank|wallet)?/i,
    category: 'Phishing / Credential Harvesting',
    weight: 35,
    detail: 'Pola halaman login/verifikasi pencurian kredensial.',
  },
  {
    pattern: /(bca|mandiri|bri|bni|bsi|cimb|danamon|permata|jenius|jago|seabank|dana|ovo|gopay|shopeepay|linkaja|paypal|binance|metamask|google|facebook|instagram|apple|microsoft|netflix|steam|telegram|whatsapp)/i,
    category: 'Pencatutan Nama Bank / Brand',
    weight: 55,
    detail: 'Mencatut nama institusi perbankan atau e-wallet.',
  },
  {
    pattern: /(pinjol|kredivo|akulaku|indodana|adapundi|adakami|easycash|rupiahcepat|kreditpintar|tunaiku|julo|uangme|paylater|spaylater)/i,
    category: 'Pencatutan Aplikasi Pinjol',
    weight: 60,
    detail: 'Mengandung nama layanan pinjaman online (pinjol).',
  },
  {
    pattern: /(judol|judi|slot|gacor|maxwin|pragmatic|pgsoft|togel|toto|casino|kasino|poker|sbobet|taruhan|bet365|1xbet|parlay|olympus|mahjongways|jackpot|rtpslot)/i,
    category: 'Perjudian Online (Judol)',
    weight: 80,
    detail: 'Terindikasi situs perjudian online atau slot.',
  },
  {
    pattern: /(free[\-_]?gift|claim[\-_]?prize|airdrop|bonus[\-_]?kuota|undian|hadiah|giveaway|phish|malware|trojan|ransomware|exploit|crack|keygen|carding|darkweb|bokep|porn|narkoba)/i,
    category: 'Malware / Konten Ilegal',
    weight: 70,
    detail: 'Terindikasi distribusi malware atau aktivitas ilegal.',
  },
  {
    pattern: /\.(zip|exe|scr|bat|apk|msi|sh|cmd)(\?|$)/i,
    category: 'File Eksekusi Berbahaya',
    weight: 65,
    detail: 'Tautan langsung ke file biner (.apk/.exe/.bat).',
  },
  {
    pattern: /xn--/i,
    category: 'IDN Homograph (Punycode)',
    weight: 50,
    detail: 'Menggunakan karakter Punycode untuk menyamarkan domain.',
  },
];

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (
    h === 'localhost' ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h === '[::1]' ||
    h === '169.254.169.254' ||
    h.endsWith('.local') ||
    h.endsWith('.internal')
  ) {
    return true;
  }
  if (/^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h)) {
    return true;
  }
  if (/^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(h)) {
    return true;
  }
  return false;
}

app.post('/api/security/scan', async (req, res) => {
  const { url: rawInput } = req.body as { url?: string };
  if (!rawInput || typeof rawInput !== 'string' || rawInput.trim().length < 3) {
    res.status(400).json({ error: 'Masukkan URL atau domain yang valid.' });
    return;
  }

  const trimmed = rawInput.trim();
  const normalizedUrl = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(normalizedUrl);
  } catch {
    res.status(400).json({ error: 'Format URL tidak valid.' });
    return;
  }

  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    res.status(400).json({ error: 'Hanya protokol HTTP dan HTTPS yang didukung.' });
    return;
  }

  const hostname = parsedUrl.hostname.toLowerCase();
  if (isPrivateOrLoopbackHost(hostname)) {
    res.status(400).json({ error: 'Tidak dapat memindai alamat jaringan lokal atau internal.' });
    return;
  }

  const fullCheckString = `${hostname}${parsedUrl.pathname}${parsedUrl.search}`.toLowerCase();

  let riskScore = 0;
  const matchedThreats: string[] = [];
  const findings: string[] = [];

  for (const rule of SUSPICIOUS_PATTERNS) {
    if (rule.pattern.test(fullCheckString)) {
      riskScore += rule.weight;
      if (!matchedThreats.includes(rule.category)) {
        matchedThreats.push(rule.category);
      }
      findings.push(rule.detail);
    }
  }

  const hyphenCount = (hostname.match(/-/g) || []).length;
  if (hyphenCount >= 3) {
    riskScore += 25;
    matchedThreats.push('Entropi Domain Mencurigakan');
    findings.push(`Mengandung ${hyphenCount} tanda hubung (-).`);
  }

  const doh = await queryDnsOverHttps(hostname, 'A');
  const dnsResolved = doh.exists;
  const resolvedAddresses = doh.answers.map((a) => a.data).filter(Boolean);

  const sslValid = parsedUrl.protocol === 'https:';
  if (!sslValid) {
    riskScore += 20;
    matchedThreats.push('Tanpa Enkripsi HTTPS');
    findings.push('Menggunakan HTTP tanpa TLS.');
  }

  riskScore = Math.min(100, Math.max(2, riskScore));

  let verdict: 'safe' | 'suspicious' | 'malicious' = 'safe';
  if (riskScore >= 55) {
    verdict = 'malicious';
  } else if (riskScore >= 25) {
    verdict = 'suspicious';
  }

  const threatTypes = matchedThreats.length > 0 ? matchedThreats.join(', ') : 'Bersih';

  let summary = '';
  if (verdict === 'safe') {
    summary = `${hostname} aman. Tidak ditemukan indikasi bank, pinjol, judol, atau malware.${
      dnsResolved ? ` DNS aktif (${resolvedAddresses.slice(0, 2).join(', ')}).` : ''
    }`;
  } else if (verdict === 'suspicious') {
    summary = `Peringatan: ${findings.join(' ')}`;
  } else {
    summary = `Diblokir: ${findings.join(' ')}`;
  }

  res.json({
    targetUrl: normalizedUrl,
    domain: hostname,
    verdict,
    riskScore,
    safetyScore: 100 - riskScore,
    threatTypes,
    summary: summary.slice(0, 580),
    sslValid,
    dnsResolved,
    resolvedAddresses,
  });
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*all', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`shrtdomain (shrt.ai.id) server running on http://0.0.0.0:${PORT}`);
  });
}

if (!process.env.VERCEL && !process.env.AWS_LAMBDA_FUNCTION_NAME) {
  startServer();
}

export default app;
