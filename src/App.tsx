import React, { useState, useEffect, useMemo } from 'react';
import AOS from 'aos';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  setDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  query,
  where,
  orderBy,
  limit,
} from 'firebase/firestore';
import {
  Search,
  Trash2,
  LogOut,
  RefreshCw,
  Lock,
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  ShieldAlert,
  KeyRound,
  Copy,
  Check,
  Eye,
  EyeOff,
} from 'lucide-react';
import {
  auth,
  db,
  isAuthorizedAdmin,
  loginWithGoogle,
  logoutUser,
  handleFirestoreError,
  OperationType,
  apiUrl,
  safeJson,
  generateClientSecurityToken,
} from './firebase';
import {
  SubdomainDoc,
  SecurityScanDoc,
  CloudflareStatus,
  PrimaryRecordType,
  SecurityVerdict,
  UserPlanDoc,
  PaymentTransactionDoc,
} from './types';
import { validateSubdomainName } from './domainPolicy';
import { LandingPage } from './components/LandingPage';
import { CheckSubdomainPage } from './components/CheckSubdomainPage';
import { SubdomainVisitPage } from './components/SubdomainVisitPage';
import { DnsRecordsModal } from './components/DnsRecordsModal';
import { UpgradePlanModal } from './components/UpgradePlanModal';
import { PaymentInvoiceModal } from './components/PaymentInvoiceModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import {
  PublicTopbar,
  WorkspaceSidebar,
  WorkspaceTopbar,
  MobileDrawer,
} from './components/NavigationShell';
import { Footer } from './components/Footer';

type RoutePage = 'landing' | 'check' | 'dashboard' | 'scanner' | 'admin' | 'visit';

function detectInitialRoute(): { page: RoutePage; visitDomain: string; checkQuery: string } {
  const host = window.location.hostname.toLowerCase();
  const rootDomain = 'shrt.ai.id';

  // Wildcard DNS (*) Subdomain Host Detection (like Next.js middleware)
  if (host !== rootDomain && host !== `www.${rootDomain}` && host.endsWith(`.${rootDomain}`)) {
    const subFromHost = host.replace(`.${rootDomain}`, '');
    if (subFromHost) {
      return { page: 'visit', visitDomain: subFromHost, checkQuery: '' };
    }
  }

  const path = window.location.pathname.toLowerCase();
  const params = new URLSearchParams(window.location.search);
  const qDomain = params.get('domain') || '';
  const qClaim = params.get('claim') || '';

  if (path.startsWith('/parking/')) {
    const subFromPath = decodeURIComponent(path.replace(/^\/parking\//, '').split('/')[0] || '');
    return { page: 'visit', visitDomain: subFromPath || qDomain, checkQuery: '' };
  }
  if (path === '/visit' || path.startsWith('/visit')) {
    return { page: 'visit', visitDomain: qDomain, checkQuery: '' };
  }
  if (qClaim) {
    return { page: 'check', visitDomain: '', checkQuery: qClaim };
  }
  if (path === '/check' || path.startsWith('/check')) {
    return { page: 'check', visitDomain: '', checkQuery: qDomain };
  }
  if (path === '/dashboard' || path.startsWith('/dashboard') || path === '/console') {
    return { page: 'dashboard', visitDomain: '', checkQuery: '' };
  }
  if (path === '/scanner') {
    return { page: 'scanner', visitDomain: '', checkQuery: '' };
  }
  if (path === '/admin') {
    return { page: 'admin', visitDomain: '', checkQuery: '' };
  }
  return { page: 'landing', visitDomain: '', checkQuery: '' };
}

function MainApp() {
  const initialRoute = detectInitialRoute();
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [routePage, setRoutePage] = useState<RoutePage>(initialRoute.page);
  const [checkInitialQuery, setCheckInitialQuery] = useState(initialRoute.checkQuery);
  const [visitDomainQuery, setVisitDomainQuery] = useState(initialRoute.visitDomain);

  const [dnsStatus, setDnsStatus] = useState<CloudflareStatus>({
    mode: 'managed_edge',
    connected: true,
    rootDomain: 'shrt.ai.id',
    zoneName: 'shrt.ai.id',
    nameservers: ['ns1.shrt.ai.id', 'ns2.shrt.ai.id'],
    message: 'shrtdomain DNS Zone shrt.ai.id',
  });

  // Personal API Security Token state (required for all subdomain mutations)
  const [personalApiToken, setPersonalApiToken] = useState('');
  const [tokenUpdatedAt, setTokenUpdatedAt] = useState('');
  const [rotatingToken, setRotatingToken] = useState(false);
  const [copiedToken, setCopiedToken] = useState(false);

  // Admin Runtime DNS Engine Credentials state
  const [adminDnsTokenInput, setAdminDnsTokenInput] = useState('');
  const [adminDnsZoneInput, setAdminDnsZoneInput] = useState('');
  const [savingAdminCreds, setSavingAdminCreds] = useState(false);
  const [showAdminCredsForm, setShowAdminCredsForm] = useState(false);
  const [adminCredsFeedback, setAdminCredsFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [syncingSubId, setSyncingSubId] = useState<string | null>(null);
  const [deletingSubId, setDeletingSubId] = useState<string | null>(null);

  // Admin WijayaPay QRIS Payment Gateway Credentials state
  const [wijayaCodeMerchantInput, setWijayaCodeMerchantInput] = useState('');
  const [wijayaApiKeyInput, setWijayaApiKeyInput] = useState('');
  const [wijayaNominalInput, setWijayaNominalInput] = useState<number>(10000);
  const [wijayaConfigured, setWijayaConfigured] = useState(false);
  const [savingWijayaCreds, setSavingWijayaCreds] = useState(false);
  const [wijayaCredsFeedback, setWijayaCredsFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [userPlanDoc, setUserPlanDoc] = useState<UserPlanDoc | null>(null);
  const [allUserPlans, setAllUserPlans] = useState<UserPlanDoc[]>([]);
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);

  // User Payment History & Invoice Viewer state + Admin Revenue state
  const [userPayments, setUserPayments] = useState<PaymentTransactionDoc[]>([]);
  const [loadingUserPayments, setLoadingUserPayments] = useState(false);
  const [selectedInvoiceTx, setSelectedInvoiceTx] = useState<PaymentTransactionDoc | null>(null);
  const [checkingTxRefId, setCheckingTxRefId] = useState<string | null>(null);
  const [adminPaidTransactions, setAdminPaidTransactions] = useState<PaymentTransactionDoc[]>([]);

  const [subdomains, setSubdomains] = useState<SubdomainDoc[]>([]);
  const [loadingSubdomains, setLoadingSubdomains] = useState(false);
  const [scans, setScans] = useState<SecurityScanDoc[]>([]);
  const [loadingScans, setLoadingScans] = useState(false);

  const [claimPrefix, setClaimPrefix] = useState('');
  const [claimRecordType, setClaimRecordType] = useState<PrimaryRecordType>('CNAME');
  const [claimTarget, setClaimTarget] = useState('');
  const [claimTtl] = useState<number>(3600);
  const [claiming, setClaiming] = useState(false);
  const [claimFeedback, setClaimFeedback] = useState<{
    type: 'error' | 'success';
    text: string;
    createdPrefix?: string;
  } | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSubdomainForDns, setSelectedSubdomainForDns] = useState<SubdomainDoc | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showTokenRaw, setShowTokenRaw] = useState(false);

  const [scanUrlInput, setScanUrlInput] = useState('');
  const [scanning, setScanning] = useState(false);
  const [latestScanResult, setLatestScanResult] = useState<{
    targetUrl: string;
    domain: string;
    verdict: SecurityVerdict;
    riskScore: number;
    safetyScore: number;
    threatTypes: string;
    summary: string;
    sslValid: boolean;
    dnsResolved: boolean;
    resolvedAddresses: string[];
  } | null>(null);
  const [scanError, setScanError] = useState('');
  const [simulatingTraffic, setSimulatingTraffic] = useState(false);
  const [togglingSubId, setTogglingSubId] = useState<string | null>(null);
  const [adminModerationFeedback, setAdminModerationFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const isAdminUser = isAuthorizedAdmin(user?.email);
  const currentPlan: 'free' | 'unlimited' = userPlanDoc?.plan === 'unlimited' ? 'unlimited' : 'free';
  const isAccountSuspended = userPlanDoc?.accountStatus === 'suspended';

  const navigateTo = (page: RoutePage, customQuery?: string) => {
    if (page === 'check' && customQuery !== undefined) {
      setCheckInitialQuery(customQuery);
    }
    if (page === 'visit' && customQuery !== undefined) {
      setVisitDomainQuery(customQuery);
    }
    setRoutePage(page);
    const targetPath =
      page === 'landing'
        ? '/'
        : page === 'check'
        ? customQuery
          ? `/check?claim=${encodeURIComponent(customQuery)}`
          : '/check'
        : page === 'dashboard'
        ? '/dashboard'
        : page === 'scanner'
        ? '/scanner'
        : page === 'visit'
        ? `/parking/${encodeURIComponent(customQuery || visitDomainQuery)}`
        : '/admin';
    try {
      window.history.pushState({}, '', targetPath);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      // Ignore in restricted iframe
    }
  };

  useEffect(() => {
    const onPopState = () => {
      const detected = detectInitialRoute();
      setRoutePage(detected.page);
      if (detected.visitDomain) {
        setVisitDomainQuery(detected.visitDomain);
      }
      if (detected.checkQuery) {
        setCheckInitialQuery(detected.checkQuery);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Initialize AOS scroll animations & refresh on page navigation
  useEffect(() => {
    AOS.init({
      duration: 650,
      easing: 'ease-out-cubic',
      once: true,
      offset: 36,
    });
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      AOS.refresh();
    }, 80);
    return () => clearTimeout(timer);
  }, [routePage, user]);

  useEffect(() => {
    fetch(apiUrl('/api/dns/status'))
      .then((r) => safeJson<CloudflareStatus>(r))
      .then(({ data }) => {
        if (data && data.rootDomain) {
          setDnsStatus((prev) => ({
            ...prev,
            ...data,
            liveConfigured: data.liveConfigured || prev.liveConfigured,
            hasCredentials: data.hasCredentials || prev.hasCredentials,
          }));
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  // Issue, load, or rotate Personal API Security Token (Auto-generated immediately on login & persisted in Firestore)
  const fetchOrRotateSecurityToken = async (currentUser: User, rotate = false): Promise<string> => {
    const tokenDocRef = doc(db, 'user_api_tokens', currentUser.uid);
    try {
      if (rotate) setRotatingToken(true);
      const idToken = await currentUser.getIdToken();

      // 1. Check existing active token in Firestore unless rotating
      let existingStoredToken = '';
      let docExists = false;
      try {
        const snap = await getDoc(tokenDocRef);
        if (snap.exists()) {
          docExists = true;
          const docData = snap.data() as { token?: string; status?: string };
          if (docData.token && docData.status === 'active') {
            existingStoredToken = docData.token;
          }
        }
      } catch {
        // Continue to issue token
      }

      // 2. Request or register token with backend API (safe JSON parsing prevents empty-body errors)
      let issuedToken = !rotate && existingStoredToken ? existingStoredToken : '';
      let issuedUpdatedAt = new Date().toISOString();
      let serverMessage = '';

      try {
        const res = await fetch(apiUrl('/api/dns/token'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            rotate,
            existingToken: !rotate && existingStoredToken ? existingStoredToken : undefined,
          }),
        });
        const { data } = await safeJson<{
          token?: string;
          updatedAt?: string;
          message?: string;
        }>(res);
        if (res.ok && data?.token) {
          issuedToken = data.token;
          issuedUpdatedAt = data.updatedAt || issuedUpdatedAt;
          serverMessage = data.message || '';
        }
      } catch {
        // Fallback to local cryptographic token generator when API is offline
      }

      // 3. Guarantee instant token generation right after login even on static hosting
      if (!issuedToken) {
        issuedToken = generateClientSecurityToken();
      }

      // 4. Persist to Firestore /user_api_tokens/{uid} so quota & anti-abuse checks always verify against Firestore
      if (currentUser.email) {
        try {
          if (!docExists) {
            await setDoc(tokenDocRef, {
              ownerId: currentUser.uid,
              email: currentUser.email.slice(0, 254),
              token: issuedToken,
              status: 'active',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } else if (rotate || issuedToken !== existingStoredToken) {
            await updateDoc(tokenDocRef, {
              token: issuedToken,
              status: 'active',
              updatedAt: serverTimestamp(),
            });
          }
        } catch {
          // Ignore transient Firestore race
        }
      }

      setPersonalApiToken(issuedToken);
      setTokenUpdatedAt(issuedUpdatedAt);
      if (rotate) {
        setClaimFeedback({
          type: 'success',
          text:
            serverMessage ||
            'Personal API Security Token berhasil diperbarui di Firestore. Token lama otomatis dinonaktifkan.',
        });
      }
      return issuedToken;
    } catch {
      // Fallback
    } finally {
      if (rotate) setRotatingToken(false);
    }
    return '';
  };

  useEffect(() => {
    if (!authReady || !user) {
      setPersonalApiToken('');
      setTokenUpdatedAt('');
      return;
    }
    fetchOrRotateSecurityToken(user, false);
  }, [authReady, user]);

  // Admin-only Firestore listener for persisted DNS Engine credentials (/admin_settings/dns_config)
  useEffect(() => {
    if (!authReady || !user || !isAdminUser) return;
    const configRef = doc(db, 'admin_settings', 'dns_config');
    const unsub = onSnapshot(
      configRef,
      async (snap) => {
        if (!snap.exists()) return;
        const cfg = snap.data() as {
          apiToken?: string;
          zoneId?: string;
          rootDomain?: string;
          authEmail?: string;
        };
        if (cfg.zoneId) {
          setAdminDnsZoneInput((prev) => prev || cfg.zoneId || '');
        }
        if (cfg.apiToken && cfg.zoneId) {
          setDnsStatus((prev) => ({
            ...prev,
            connected: true,
            liveConfigured: true,
            hasCredentials: true,
            upstreamError: undefined,
            rootDomain: cfg.rootDomain || prev.rootDomain,
            message: `Kredensial DNS Engine tersimpan di Firestore (${cfg.rootDomain || prev.rootDomain}).`,
          }));

          // Silently hydrate running backend server if it does not have credentials in memory yet
          try {
            const idToken = await user.getIdToken();
            await fetch(apiUrl('/api/dns/admin/credentials'), {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${idToken}`,
              },
              body: JSON.stringify({
                apiToken: cfg.apiToken,
                zoneId: cfg.zoneId,
                authEmail: cfg.authEmail || user.email,
              }),
            });
          } catch {
            // Silent hydrate fallback
          }
        }
      },
      () => {
        // Ignore if not yet created
      }
    );
    return () => unsub();
  }, [authReady, user, isAdminUser]);

  // Admin check for server-only WijayaPay QRIS Payment Gateway configuration (never stored in Firestore)
  useEffect(() => {
    if (!authReady || !user || !isAdminUser) return;
    let cancelled = false;
    (async () => {
      try {
        const idToken = await user.getIdToken();
        const res = await fetch(apiUrl('/api/payment/config'), {
          headers: {
            Authorization: `Bearer ${idToken}`,
          },
        });
        const { data, isJson } = await safeJson<{
          configured?: boolean;
          nominal?: number;
          codeMerchantMasked?: string;
        }>(res);
        if (!cancelled && res.ok && isJson && data) {
          setWijayaConfigured(Boolean(data.configured));
          if (typeof data.nominal === 'number' && data.nominal >= 1000) {
            setWijayaNominalInput(data.nominal);
          }
          if (data.codeMerchantMasked) {
            setWijayaCodeMerchantInput((prev) => prev || data.codeMerchantMasked || '');
          }
        }
      } catch {
        // Ignore network error
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authReady, user, isAdminUser]);

  const handleSaveWijayaPayCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !user.email || !isAdminUser) return;
    const cleanMerchant = wijayaCodeMerchantInput.trim();
    const cleanApiKey = wijayaApiKeyInput.trim();
    const cleanNominal =
      Number.isFinite(wijayaNominalInput) && wijayaNominalInput >= 1000
        ? Math.round(wijayaNominalInput)
        : 10000;

    if (cleanMerchant.length < 2 || cleanApiKey.length < 4) {
      setWijayaCredsFeedback({
        type: 'error',
        text: 'code_merchant dan api_key WijayaPay wajib diisi dengan benar.',
      });
      return;
    }

    setSavingWijayaCreds(true);
    setWijayaCredsFeedback(null);

    try {
      const idToken = await user.getIdToken();
      const res = await fetch(apiUrl('/api/payment/admin/credentials'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          codeMerchant: cleanMerchant,
          apiKey: cleanApiKey,
          nominal: cleanNominal,
        }),
      });
      const { data, isJson } = await safeJson<{ message?: string; error?: string }>(res);
      if (!res.ok || !isJson) {
        throw new Error(data?.error || 'Gagal mengaktifkan kredensial WijayaPay di server.');
      }

      setWijayaConfigured(true);
      setWijayaApiKeyInput('');
      setWijayaCredsFeedback({
        type: 'success',
        text:
          data?.message ||
          `Kredensial WijayaPay QRIS (Merchant: ${cleanMerchant}, Nominal: Rp ${cleanNominal.toLocaleString(
            'id-ID'
          )}) berhasil diaktifkan di konfigurasi server (tanpa disimpan ke Firestore).`,
      });
    } catch (err) {
      setWijayaCredsFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Gagal mengaktifkan kredensial WijayaPay di server.',
      });
    } finally {
      setSavingWijayaCreds(false);
    }
  };

  const handleCopyToken = async () => {
    if (!personalApiToken) return;
    try {
      await navigator.clipboard.writeText(personalApiToken);
      setCopiedToken(true);
      setTimeout(() => setCopiedToken(false), 1800);
    } catch {
      // Ignore clipboard restriction
    }
  };

  const handleSaveAdminDnsCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !user.email || !isAdminUser) return;
    const cleanToken = adminDnsTokenInput.trim();
    const cleanZone = adminDnsZoneInput.trim();
    if (cleanToken.length < 10 || cleanZone.length < 10) {
      setAdminCredsFeedback({
        type: 'error',
        text: 'API Token dan Zone ID wajib diisi minimal 10 karakter.',
      });
      return;
    }

    setSavingAdminCreds(true);
    setAdminCredsFeedback(null);
    try {
      // 1. Save API Token & Zone ID directly to Firestore (/admin_settings/dns_config) first!
      const configPath = 'admin_settings/dns_config';
      try {
        await setDoc(doc(db, 'admin_settings', 'dns_config'), {
          apiToken: cleanToken.slice(0, 256),
          zoneId: cleanZone.slice(0, 128),
          rootDomain: (dnsStatus.rootDomain || 'shrt.ai.id').slice(0, 100),
          authEmail: user.email.slice(0, 254),
          updatedBy: user.email.slice(0, 254),
          updatedAt: serverTimestamp(),
        });
      } catch (fsErr) {
        handleFirestoreError(fsErr, OperationType.WRITE, configPath);
      }

      // 2. Also sync & verify against live backend API if available (with safe JSON parsing)
      const idToken = await user.getIdToken();
      let backendMessage = '';
      let backendError = '';

      try {
        const res = await fetch(apiUrl('/api/dns/admin/credentials'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            apiToken: cleanToken,
            zoneId: cleanZone,
            authEmail: user.email,
          }),
        });
        const { data, isJson } = await safeJson<{
          connected?: boolean;
          liveConfigured?: boolean;
          upstreamError?: string;
          error?: string;
          message?: string;
        }>(res);

        if (isJson && data) {
          if (!res.ok) {
            backendError = data.error || data.upstreamError || '';
          } else {
            backendMessage = data.message || '';
          }
        }
      } catch {
        // Backend unreachable or static deployment — Firestore persistence already succeeded!
      }

      if (backendError) {
        setDnsStatus((prev) => ({
          ...prev,
          connected: false,
          liveConfigured: false,
          hasCredentials: true,
          upstreamError: backendError,
        }));
        setAdminCredsFeedback({
          type: 'error',
          text: backendError,
        });
      } else {
        setDnsStatus((prev) => ({
          ...prev,
          connected: true,
          liveConfigured: true,
          hasCredentials: true,
          upstreamError: undefined,
          message:
            backendMessage ||
            `API Token & Zone ID untuk ${prev.rootDomain} berhasil disimpan permanen ke Firestore!`,
        }));
        setAdminCredsFeedback({
          type: 'success',
          text:
            backendMessage ||
            `API Token & Zone ID untuk ${dnsStatus.rootDomain} berhasil disimpan permanen ke Firestore!`,
        });
        setAdminDnsTokenInput('');
        setShowAdminCredsForm(false);
      }
    } catch (err) {
      setAdminCredsFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan kredensial DNS ke Firestore.',
      });
    } finally {
      setSavingAdminCreds(false);
    }
  };

  const handleSyncSubdomainToDns = async (sub: SubdomainDoc) => {
    if (!user) return;
    setSyncingSubId(sub.id);
    setClaimFeedback(null);
    try {
      const idToken = await user.getIdToken();
      const activeSecurityToken =
        personalApiToken || (await fetchOrRotateSecurityToken(user, false));
      const isDefaultParking =
        !sub.targetValue || sub.targetValue === 'parking';

      if (isDefaultParking) {
        setClaimFeedback({
          type: 'success',
          text: `${sub.fullDomain} berada dalam mode Wildcard (*) Parking (kosong di DNS agar mengarah ke /parking/${sub.subdomain}). Klik "Hubungkan DNS" untuk mengisi IP atau CNAME hosting Anda.`,
        });
        return;
      }

      const dnsRes = await fetch(apiUrl('/api/dns/records'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
          'X-Shrtdomain-Token': activeSecurityToken,
        },
        body: JSON.stringify({
          name: sub.recordType === 'TXT' ? sub.subdomain : sub.fullDomain,
          rawHost: sub.subdomain,
          subdomainPrefix: sub.subdomain,
          type: sub.recordType,
          content: sub.targetValue,
          ttl: sub.ttl > 1 ? sub.ttl : 3600,
          proxied: false,
          comment:
            sub.recordType === 'TXT'
              ? 'TXT verification (auto-delete 64h)'
              : `shrtdomain record (${sub.fullDomain})`,
          existingRecordId: sub.cfRecordId,
        }),
      });
      const { data: dnsData, isJson } = await safeJson<{
        cfRecordId?: string;
        result?: { id?: string };
        error?: string;
      }>(dnsRes);
      if (!dnsRes.ok || !isJson || !dnsData) {
        setClaimFeedback({
          type: 'error',
          text:
            dnsData?.error ||
            `Gagal menyinkronkan ${sub.fullDomain} ke DNS Engine (pastikan endpoint /api aktif).`,
        });
        return;
      }

      const realId = dnsData.result?.id || dnsData.cfRecordId || sub.cfRecordId;
      await updateDoc(doc(db, 'subdomains', sub.id), {
        cfRecordId: realId.slice(0, 128),
        proxied: false,
        ttl: sub.ttl > 1 ? sub.ttl : 3600,
        updatedAt: serverTimestamp(),
      });

      setClaimFeedback({
        type: 'success',
        text: `Record spesifik ${sub.fullDomain} (${sub.recordType} → ${sub.targetValue}) berhasil disinkronkan dalam mode DNS Only agar langsung masuk ke hosting Anda! [ID: ${realId}]`,
      });
    } catch (err) {
      setClaimFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyinkronkan record ke DNS.',
      });
    } finally {
      setSyncingSubId(null);
    }
  };

  // Ensure every signed-in user has a /user_plans/{uid} record
  useEffect(() => {
    if (!authReady || !user || !user.email) {
      setUserPlanDoc(null);
      return;
    }

    const path = `user_plans/${user.uid}`;
    const unsub = onSnapshot(
      doc(db, 'user_plans', user.uid),
      async (snap) => {
        if (snap.exists()) {
          const planData = snap.data() as Omit<UserPlanDoc, 'id'>;
          setUserPlanDoc({
            id: snap.id,
            ...planData,
          });
          if (planData.accountStatus !== 'suspended') {
            getDoc(doc(db, 'public_users', user.uid))
              .then((pubSnap) => {
                if (!pubSnap.exists()) {
                  return setDoc(doc(db, 'public_users', user.uid), {
                    ownerId: user.uid,
                    status: 'active',
                    updatedAt: serverTimestamp(),
                  });
                }
              })
              .catch(() => {});
          }
        } else {
          try {
            await setDoc(doc(db, 'user_plans', user.uid), {
              ownerId: user.uid,
              email: user.email!.slice(0, 254),
              plan: 'free',
              accountStatus: 'active',
              proExpiresAt: 'none',
              priceIdr: 0,
              paymentMethod: 'Starter Free',
              invoiceRef: 'FREE-TIER',
              updatedAt: serverTimestamp(),
            });
            await setDoc(doc(db, 'public_users', user.uid), {
              ownerId: user.uid,
              status: 'active',
              updatedAt: serverTimestamp(),
            }).catch(() => {});
          } catch {
            // Ignore race on initial bootstrap
          }
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.GET, path);
      }
    );
    return () => unsub();
  }, [authReady, user]);

  // Admin-only listener for all user accounts in /user_plans
  useEffect(() => {
    if (!authReady || !user || !isAdminUser) {
      setAllUserPlans([]);
      return;
    }

    const path = 'user_plans';
    const q = query(collection(db, path), limit(100));
    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const list: UserPlanDoc[] = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<UserPlanDoc, 'id'>),
        }));
        setAllUserPlans(list);
        // Backfill /public_users for existing accounts so real-time counter includes all active users
        list.forEach((uPlan) => {
          if (!uPlan.ownerId) return;
          getDoc(doc(db, 'public_users', uPlan.ownerId))
            .then((pubSnap) => {
              const targetStatus = uPlan.accountStatus === 'suspended' ? 'suspended' : 'active';
              if (!pubSnap.exists() || pubSnap.data()?.status !== targetStatus) {
                return setDoc(doc(db, 'public_users', uPlan.ownerId), {
                  ownerId: uPlan.ownerId,
                  status: targetStatus,
                  updatedAt: serverTimestamp(),
                });
              }
            })
            .catch(() => {});
        });
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    );
    return () => unsub();
  }, [authReady, user, isAdminUser]);

  // Per-account Payment History listener (/payment_transactions where ownerId == user.uid)
  useEffect(() => {
    if (!authReady || !user) {
      setUserPayments([]);
      return;
    }

    setLoadingUserPayments(true);
    const path = 'payment_transactions';
    const q = query(collection(db, path), where('ownerId', '==', user.uid));
    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const list: PaymentTransactionDoc[] = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<PaymentTransactionDoc, 'id'>),
        }));
        list.sort((a, b) => {
          const tA = a.createdAt && typeof a.createdAt.toMillis === 'function' ? a.createdAt.toMillis() : 0;
          const tB = b.createdAt && typeof b.createdAt.toMillis === 'function' ? b.createdAt.toMillis() : 0;
          return tB - tA;
        });
        setUserPayments(list);
        setLoadingUserPayments(false);
      },
      (err) => {
        setLoadingUserPayments(false);
        handleFirestoreError(err, OperationType.LIST, path);
      }
    );
    return () => unsub();
  }, [authReady, user]);

  // Admin-only Revenue listener (/payment_transactions where statusPembayaran == 'paid')
  useEffect(() => {
    if (!authReady || !user || !isAdminUser) {
      setAdminPaidTransactions([]);
      return;
    }

    const path = 'payment_transactions';
    const q = query(collection(db, path), where('statusPembayaran', '==', 'paid'));
    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const list: PaymentTransactionDoc[] = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<PaymentTransactionDoc, 'id'>),
        }));
        setAdminPaidTransactions(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    );
    return () => unsub();
  }, [authReady, user, isAdminUser]);

  const handleRefreshPaymentTxStatus = async (tx: PaymentTransactionDoc) => {
    if (!user || checkingTxRefId === tx.refId) return;
    setCheckingTxRefId(tx.refId);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch(
        apiUrl(`/api/payment/qris/status?ref_id=${encodeURIComponent(tx.refId)}`),
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${idToken}`,
          },
        }
      );
      const { data, isJson } = await safeJson<{
        success?: boolean;
        status_pembayaran?: 'pending' | 'paid' | 'expired' | 'failed';
        data?: {
          trx_reference?: string;
          total_bayar?: number;
          total_fee?: number;
          qr_string?: string;
          expired?: string;
        };
      }>(res);
      if (res.ok && isJson && data?.status_pembayaran) {
        const nextStatus = data.status_pembayaran;
        await updateDoc(doc(db, 'payment_transactions', tx.refId), {
          statusPembayaran: nextStatus,
          trxReference: (data.data?.trx_reference || tx.trxReference || tx.refId).slice(0, 100),
          totalBayar: Number(data.data?.total_bayar || tx.totalBayar || 10000),
          totalFee: Number(data.data?.total_fee || tx.totalFee || 0),
          qrString: (data.data?.qr_string || tx.qrString).slice(0, 2048),
          expired: (data.data?.expired || tx.expired || '-').slice(0, 64),
          updatedAt: serverTimestamp(),
        });
        if (nextStatus === 'paid' && currentPlan !== 'unlimited') {
          await handleConfirmUpgrade('QRIS WijayaPay', tx.refId);
        }
      }
    } catch {
      // Ignore transient check error
    } finally {
      setCheckingTxRefId(null);
    }
  };

  // Subdomains listener
  useEffect(() => {
    if (!authReady || !user) {
      setSubdomains([]);
      return;
    }

    setLoadingSubdomains(true);
    const path = 'subdomains';
    const subdomainsRef = collection(db, path);
    const q = isAdminUser
      ? query(subdomainsRef, orderBy('createdAt', 'desc'), limit(100))
      : query(subdomainsRef, where('ownerId', '==', user.uid));

    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const list: SubdomainDoc[] = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<SubdomainDoc, 'id'>),
        }));
        setSubdomains(list);
        setLoadingSubdomains(false);
      },
      (err) => {
        setLoadingSubdomains(false);
        handleFirestoreError(err, OperationType.LIST, path);
      }
    );

    return () => unsub();
  }, [authReady, user, isAdminUser]);

  // Security scans listener
  useEffect(() => {
    if (!authReady || !user) {
      setScans([]);
      return;
    }

    setLoadingScans(true);
    const path = 'security_scans';
    const scansRef = collection(db, path);
    const q = isAdminUser
      ? query(scansRef, orderBy('createdAt', 'desc'), limit(50))
      : query(scansRef, where('ownerId', '==', user.uid));

    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const list: SecurityScanDoc[] = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<SecurityScanDoc, 'id'>),
        }));
        setScans(list);
        setLoadingScans(false);
      },
      (err) => {
        setLoadingScans(false);
        handleFirestoreError(err, OperationType.LIST, path);
      }
    );

    return () => unsub();
  }, [authReady, user, isAdminUser]);

  useEffect(() => {
    if (selectedSubdomainForDns) {
      const updated = subdomains.find((s) => s.id === selectedSubdomainForDns.id);
      if (updated) {
        setSelectedSubdomainForDns(updated);
      }
    }
  }, [subdomains, selectedSubdomainForDns]);

  const userOwnedSubdomains = useMemo(() => {
    if (!user) return [];
    return subdomains.filter((s) => s.ownerId === user.uid);
  }, [subdomains, user]);

  const handleGoogleLogin = async () => {
    try {
      const cred = await loginWithGoogle();
      if (cred.user) {
        // Immediately generate & persist Personal API Security Token right after Google login succeeds
        fetchOrRotateSecurityToken(cred.user, false);
      }
    } catch (err) {
      setClaimFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal masuk dengan Google.',
      });
    }
  };

  // User self-upgrade to Rp 10.000/month Unlimited Plan (+30 days) after verified QRIS payment
  const handleConfirmUpgrade = async (paymentMethod: string, customInvoiceRef?: string) => {
    if (!user || !user.email) {
      await loginWithGoogle();
      return;
    }
    if (isAccountSuspended) {
      throw new Error('Akun Anda sedang ditangguhkan oleh Administrator.');
    }

    const invoiceRef = (
      customInvoiceRef && customInvoiceRef.trim().length >= 3
        ? customInvoiceRef.trim()
        : `INV-SHRT-${Date.now().toString().slice(-7)}`
    ).slice(0, 100);
    const nextExpiry = new Date(Date.now() + 30 * 86400 * 1000).toISOString().slice(0, 10);
    const path = `user_plans/${user.uid}`;
    try {
      await setDoc(doc(db, 'user_plans', user.uid), {
        ownerId: user.uid,
        email: user.email.slice(0, 254),
        plan: 'unlimited',
        accountStatus: 'active',
        proExpiresAt: nextExpiry,
        priceIdr: 10000,
        paymentMethod: paymentMethod.slice(0, 60),
        invoiceRef,
        updatedAt: serverTimestamp(),
      });
      setClaimFeedback({
        type: 'success',
        text: `Pembayaran QRIS terverifikasi! Paket Pro Unlimited aktif hingga ${nextExpiry} [${invoiceRef}].`,
      });
    } catch (fsErr) {
      handleFirestoreError(fsErr, OperationType.WRITE, path);
    }
  };

  // Admin Controls for User Plan (Grant Pro, Extend Pro +30 Days, Revoke Pro, Suspend/Unsuspend User Account)
  const handleAdminManageUser = async (
    targetPlanDoc: UserPlanDoc,
    action: 'grant_pro' | 'extend_pro' | 'revoke_pro' | 'suspend_user' | 'activate_user'
  ) => {
    if (!isAdminUser) return;
    const path = `user_plans/${targetPlanDoc.ownerId}`;

    let nextPlan = targetPlanDoc.plan;
    let nextStatus = targetPlanDoc.accountStatus || 'active';
    let nextExpiry = targetPlanDoc.proExpiresAt || 'none';
    let nextPrice = targetPlanDoc.priceIdr;

    if (action === 'grant_pro') {
      nextPlan = 'unlimited';
      nextPrice = 10000;
      nextExpiry = new Date(Date.now() + 30 * 86400 * 1000).toISOString().slice(0, 10);
    } else if (action === 'extend_pro') {
      nextPlan = 'unlimited';
      nextPrice = 10000;
      const baseDate =
        targetPlanDoc.proExpiresAt && targetPlanDoc.proExpiresAt !== 'none'
          ? new Date(targetPlanDoc.proExpiresAt).getTime()
          : Date.now();
      const validBase = Number.isNaN(baseDate) ? Date.now() : Math.max(Date.now(), baseDate);
      nextExpiry = new Date(validBase + 30 * 86400 * 1000).toISOString().slice(0, 10);
    } else if (action === 'revoke_pro') {
      nextPlan = 'free';
      nextPrice = 0;
      nextExpiry = 'none';
    } else if (action === 'suspend_user') {
      nextStatus = 'suspended';
    } else if (action === 'activate_user') {
      nextStatus = 'active';
    }

    try {
      await setDoc(doc(db, 'user_plans', targetPlanDoc.ownerId), {
        ownerId: targetPlanDoc.ownerId,
        email: targetPlanDoc.email.slice(0, 254),
        plan: nextPlan,
        accountStatus: nextStatus,
        proExpiresAt: nextExpiry,
        priceIdr: nextPrice,
        paymentMethod: 'Admin Control',
        invoiceRef: `ADM-${Date.now().toString().slice(-6)}`,
        updatedAt: serverTimestamp(),
      });
      await setDoc(doc(db, 'public_users', targetPlanDoc.ownerId), {
        ownerId: targetPlanDoc.ownerId,
        status: nextStatus === 'suspended' ? 'suspended' : 'active',
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    } catch (fsErr) {
      handleFirestoreError(fsErr, OperationType.UPDATE, path);
    }
  };

  // Provision Subdomain Core (Protected by Google Login Token + Personal API Security Token)
  const provisionSubdomainCore = async (params: {
    prefix: string;
    recordType: PrimaryRecordType;
    targetValue: string;
    ttl?: number;
    proxied: boolean;
  }): Promise<{ success: boolean; message: string }> => {
    if (!user || !user.email) {
      return {
        success: false,
        message: 'Silakan masuk dengan akun Google terlebih dahulu.',
      };
    }

    if (isAccountSuspended) {
      return {
        success: false,
        message: 'Akun Anda sedang ditangguhkan (suspended) oleh Administrator.',
      };
    }

    if (currentPlan === 'free' && userOwnedSubdomains.length >= 1) {
      setShowUpgradeModal(true);
      return {
        success: false,
        message:
          'Kuota Gratis (1 Subdomain) sudah terpakai. Upgrade ke Unlimited Rp 10.000/bulan.',
      };
    }

    const escapedRoot = dnsStatus.rootDomain.replace(/\./g, '\\.');
    const cleanPrefix = params.prefix
      .trim()
      .toLowerCase()
      .replace(new RegExp(`\\.${escapedRoot}$`, 'i'), '');

    const policy = validateSubdomainName(cleanPrefix);
    if (!policy.allowed) {
      return {
        success: false,
        message: policy.reason,
      };
    }

    const cleanTarget = params.targetValue.trim() || 'parking';
    if (cleanTarget.length > 255) {
      return {
        success: false,
        message: 'Target maksimal 255 karakter.',
      };
    }

    const rootDomain = dnsStatus.rootDomain || 'shrt.ai.id';
    const fullDomain = `${cleanPrefix}.${rootDomain}`;
    const docId = `${cleanPrefix}-${rootDomain.replace(/[^a-z0-9]/g, '-')}`.slice(0, 120);

    // Check if subdomain is already linked to an account in Firestore
    if (subdomains.some((s) => (s.id === docId || s.fullDomain === fullDomain) && Boolean(s.ownerId))) {
      return {
        success: false,
        message: `Subdomain ${fullDomain} sudah terhubung ke akun lain.`,
      };
    }

    try {
      const existingSnap = await getDoc(doc(db, 'subdomains', docId));
      if (existingSnap.exists() && existingSnap.data()?.ownerId) {
        return {
          success: false,
          message: `Subdomain ${fullDomain} sudah terhubung ke akun lain.`,
        };
      }
    } catch {
      // Continue if transient lookup error
    }

    try {
      const idToken = await user.getIdToken();
      const activeSecurityToken =
        personalApiToken || (await fetchOrRotateSecurityToken(user, false));
      if (!activeSecurityToken) {
        return {
          success: false,
          message: 'Gagal mengautentikasi Personal Security Token Anda. Silakan coba lagi.',
        };
      }

      let scanData: {
        verdict?: SecurityVerdict;
        safetyScore?: number;
        summary?: string;
      } = {};
      try {
        const scanRes = await fetch(apiUrl('/api/security/scan'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: `${fullDomain}/${cleanTarget}` }),
        });
        const parsedScan = await safeJson<typeof scanData>(scanRes);
        if (parsedScan.isJson && parsedScan.data) {
          scanData = parsedScan.data;
        }
      } catch {
        // Continue with default safe baseline
      }

      const verdict: SecurityVerdict = scanData.verdict || 'safe';
      const safetyScore = typeof scanData.safetyScore === 'number' ? scanData.safetyScore : 96;
      const securityReason = (
        scanData.summary || 'Konfigurasi DNS aman.'
      ).slice(0, 490);

      const isDefaultParking = !cleanTarget || cleanTarget === 'parking';
      const effectiveRecordType: PrimaryRecordType = params.recordType;
      // CRITICAL: Always enforce proxied: false (DNS Only) for all user DNS records
      // so traffic goes directly to the user's hosting/VPS without parking interception.
      const canProxy = false;
      const effectiveTtl = params.ttl && params.ttl > 1 ? Number(params.ttl) : 3600;

      let resolvedRecordId = 'wildcard_parking';

      // IMPORTANT WILDCARD (*) RULE:
      // When user generates a new subdomain without a custom target (isDefaultParking),
      // DO NOT create a dummy A or CNAME record in DNS! Leave it empty in DNS so Wildcard (*) catches it.
      // Only create a specific DNS record when the user inputs a real target IP/CNAME/TXT.
      if (!isDefaultParking) {
        const dnsRes = await fetch(apiUrl('/api/dns/records'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
            'X-Shrtdomain-Token': activeSecurityToken,
          },
          body: JSON.stringify({
            name: effectiveRecordType === 'TXT' ? cleanPrefix : fullDomain,
            rawHost: cleanPrefix,
            subdomainPrefix: cleanPrefix,
            type: effectiveRecordType,
            content: cleanTarget,
            ttl: effectiveTtl,
            proxied: canProxy,
            comment:
              effectiveRecordType === 'TXT'
                ? 'TXT verification (auto-delete 64h)'
                : 'Domain verification record',
          }),
        });

        const { data: dnsData, isJson } = await safeJson<{
          cfRecordId?: string;
          result?: { id?: string };
          error?: string;
        }>(dnsRes);
        if (!dnsRes.ok || !isJson || !dnsData) {
          return {
            success: false,
            message: dnsData?.error || 'Gagal membuat record di shrtdomain DNS Engine.',
          };
        }

        resolvedRecordId = dnsData.result?.id || dnsData.cfRecordId || `shrt_rec_${docId}`;
      }

      const initialStatus = verdict === 'malicious' ? 'flagged' : 'active';

      const path = 'subdomains';
      try {
        await setDoc(doc(db, path, docId), {
          ownerId: user.uid,
          ownerEmail: user.email.slice(0, 254),
          subdomain: cleanPrefix,
          rootDomain: rootDomain.slice(0, 100),
          fullDomain: fullDomain.slice(0, 165),
          recordType: effectiveRecordType,
          targetValue: (isDefaultParking ? 'parking' : cleanTarget).slice(0, 255),
          ttl: effectiveTtl,
          proxied: canProxy,
          status: initialStatus,
          securityScore: Math.max(0, Math.min(100, safetyScore)),
          securityVerdict: verdict,
          securityReason,
          requests24h: 0,
          bandwidthMb24h: 0,
          blockedThreats24h: 0,
          latencyMs: 24,
          cfRecordId: resolvedRecordId.slice(0, 128),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (fsErr) {
        handleFirestoreError(fsErr, OperationType.CREATE, `${path}/${docId}`);
      }

      return {
        success: true,
        message: isDefaultParking
          ? `${fullDomain} berhasil didaftarkan (Mode Wildcard * Parking aktif — "Domain kamu sudah aktif"). Hubungkan record A/CNAME kapan saja untuk menimpa wildcard.`
          : `${fullDomain} berhasil dibuat dan langsung terhubung ke DNS (${effectiveRecordType} → ${cleanTarget}).`,
      };
    } catch (err) {
      return {
        success: false,
        message: err instanceof Error ? err.message : 'Gagal memproses subdomain.',
      };
    }
  };

  const handleClaimSubdomainForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setClaimFeedback(null);
    setClaiming(true);
    const createdSub = claimPrefix.trim().toLowerCase();
    const res = await provisionSubdomainCore({
      prefix: claimPrefix,
      recordType: claimRecordType,
      targetValue: claimTarget.trim() || 'parking',
      ttl: claimTtl,
      proxied: false,
    });
    setClaimFeedback({
      type: res.success ? 'success' : 'error',
      text: res.message,
      createdPrefix: res.success ? createdSub : undefined,
    });
    if (res.success) {
      setClaimPrefix('');
      setClaimTarget('');
    }
    setClaiming(false);
  };

  const handleUpdatePrimaryRecord = async (
    sub: SubdomainDoc,
    updates: {
      recordType: SubdomainDoc['recordType'];
      targetValue: string;
      ttl: number;
      proxied: boolean;
    }
  ) => {
    if (!user) {
      throw new Error('Wajib login Google.');
    }
    if (isAccountSuspended) {
      throw new Error('Akun Anda sedang ditangguhkan oleh Administrator.');
    }

    const idToken = await user.getIdToken();
    const activeSecurityToken =
      personalApiToken || (await fetchOrRotateSecurityToken(user, false));

    const effectiveTtl = updates.ttl > 1 ? Number(updates.ttl) : 3600;
    const dnsRes = await fetch(apiUrl('/api/dns/records'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
        'X-Shrtdomain-Token': activeSecurityToken,
      },
      body: JSON.stringify({
        name: updates.recordType === 'TXT' ? sub.subdomain : sub.fullDomain,
        rawHost: sub.subdomain,
        subdomainPrefix: sub.subdomain,
        type: updates.recordType,
        content: updates.targetValue,
        ttl: effectiveTtl,
        proxied: false, // Always DNS Only so hosting/VPS is never intercepted
        comment:
          updates.recordType === 'TXT'
            ? 'TXT verification (auto-delete 64h)'
            : 'Domain verification record',
        existingRecordId: sub.cfRecordId,
      }),
    });
    const { data: dnsData, isJson: dnsIsJson } = await safeJson<{
      cfRecordId?: string;
      result?: { id?: string };
      error?: string;
    }>(dnsRes);
    if (!dnsRes.ok || !dnsIsJson || !dnsData) {
      throw new Error(dnsData?.error || 'Gagal memperbarui DNS record di shrtdomain DNS.');
    }

    let scanData: {
      verdict?: SecurityVerdict;
      safetyScore?: number;
      summary?: string;
    } = {};
    try {
      const scanRes = await fetch(apiUrl('/api/security/scan'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: `${sub.fullDomain}/${updates.targetValue}` }),
      });
      const parsed = await safeJson<typeof scanData>(scanRes);
      if (parsed.isJson && parsed.data) {
        scanData = parsed.data;
      }
    } catch {
      // Ignore transient scan error
    }

    const newVerdict = scanData.verdict || sub.securityVerdict;
    const newScore =
      typeof scanData.safetyScore === 'number' ? scanData.safetyScore : sub.securityScore;
    const newStatus =
      newVerdict === 'malicious'
        ? 'flagged'
        : sub.status === 'flagged' && newVerdict === 'safe'
        ? 'active'
        : sub.status;

    const resolvedRecordId =
      updates.targetValue === 'parking'
        ? 'wildcard_parking'
        : dnsData.result?.id || dnsData.cfRecordId || sub.cfRecordId;

    const path = 'subdomains';
    try {
      await updateDoc(doc(db, path, sub.id), {
        recordType: updates.recordType,
        targetValue: updates.targetValue.slice(0, 255),
        ttl: effectiveTtl,
        proxied: false,
        cfRecordId: resolvedRecordId.slice(0, 128),
        status: newStatus,
        securityScore: Math.max(0, Math.min(100, newScore)),
        securityVerdict: newVerdict,
        securityReason: (scanData.summary || sub.securityReason).slice(0, 500),
        updatedAt: serverTimestamp(),
      });
    } catch (fsErr) {
      handleFirestoreError(fsErr, OperationType.UPDATE, `${path}/${sub.id}`);
    }
  };

  const handleDeleteSubdomain = async (sub: SubdomainDoc) => {
    if (!user || deletingSubId === sub.id) return;
    setDeletingSubId(sub.id);
    setClaimFeedback(null);
    try {
      const path = 'subdomains';
      const subRef = doc(db, path, sub.id);
      const snap = await getDoc(subRef);

      if (!snap.exists()) {
        setSubdomains((prev) => prev.filter((item) => item.id !== sub.id));
        if (selectedSubdomainForDns?.id === sub.id) {
          setSelectedSubdomainForDns(null);
        }
        setClaimFeedback({
          type: 'success',
          text: `Subdomain ${sub.fullDomain} telah dihapus.`,
        });
        return;
      }

      const existingOwnerId = snap.data()?.ownerId;
      if (existingOwnerId !== user.uid && !isAdminUser) {
        setClaimFeedback({
          type: 'error',
          text: 'Anda hanya dapat menghapus subdomain milik akun Anda sendiri.',
        });
        return;
      }

      const idToken = await user.getIdToken();
      const activeSecurityToken =
        personalApiToken || (await fetchOrRotateSecurityToken(user, false));

      // 1. Delete all child sub-records in Firestore AND in upstream DNS
      try {
        const childRecordsSnap = await getDocs(collection(db, `subdomains/${sub.id}/records`));
        for (const childDoc of childRecordsSnap.docs) {
          const childData = childDoc.data() as { cfRecordId?: string; host?: string };
          if (childData.cfRecordId || childData.host) {
            await fetch(
              apiUrl(`/api/dns/records/${encodeURIComponent(childData.cfRecordId || 'none')}?name=${encodeURIComponent(childData.host || '')}`),
              {
                method: 'DELETE',
                headers: {
                  Authorization: `Bearer ${idToken}`,
                  'X-Shrtdomain-Token': activeSecurityToken,
                },
              }
            ).catch(() => {});
          }
          await deleteDoc(doc(db, `subdomains/${sub.id}/records`, childDoc.id)).catch(() => {});
        }
      } catch {
        // Ignore child records cleanup error
      }

      // 2. Delete the primary subdomain record in upstream DNS (by cfRecordId AND by domain name)
      try {
        await fetch(
          apiUrl(`/api/dns/records/${encodeURIComponent(sub.cfRecordId || 'none')}?name=${encodeURIComponent(sub.fullDomain)}`),
          {
            method: 'DELETE',
            headers: {
              Authorization: `Bearer ${idToken}`,
              'X-Shrtdomain-Token': activeSecurityToken,
            },
          }
        );
      } catch {
        // Proceed with Firestore removal even if upstream DNS record is already removed
      }

      // 3. Delete subdomain document in Firestore
      await deleteDoc(subRef);
      setSubdomains((prev) => prev.filter((item) => item.id !== sub.id));
      if (selectedSubdomainForDns?.id === sub.id) {
        setSelectedSubdomainForDns(null);
      }
      setClaimFeedback({
        type: 'success',
        text: `Subdomain ${sub.fullDomain} beserta seluruh record DNS terkait telah dihapus dari Dashboard dan DNS Engine.`,
      });
    } catch (err) {
      setClaimFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus subdomain.',
      });
    } finally {
      setDeletingSubId(null);
    }
  };

  const handleRunSecurityScan = async (e: React.FormEvent, customUrl?: string) => {
    e.preventDefault();
    setScanError('');
    const targetToScan = (customUrl ?? scanUrlInput).trim();
    if (!targetToScan) {
      setScanError('Masukkan URL atau nama domain yang ingin diperiksa.');
      return;
    }

    setScanning(true);
    try {
      const res = await fetch(apiUrl('/api/security/scan'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: targetToScan }),
      });
      const { data, isJson } = await safeJson<{
        targetUrl: string;
        domain: string;
        verdict: SecurityVerdict;
        riskScore: number;
        safetyScore: number;
        threatTypes: string;
        summary: string;
        sslValid: boolean;
        dnsResolved: boolean;
        resolvedAddresses: string[];
        error?: string;
      }>(res);
      if (!res.ok || !isJson || !data) {
        throw new Error(data?.error || 'Pemindaian URL gagal. Pastikan layanan API aktif.');
      }

      setLatestScanResult(data);
      if (!customUrl) {
        setScanUrlInput(data.targetUrl);
      }

      if (user) {
        const scanId = `scan_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const path = 'security_scans';
        try {
          await setDoc(doc(db, path, scanId), {
            ownerId: user.uid,
            targetUrl: String(data.targetUrl).slice(0, 500),
            domain: String(data.domain).slice(0, 165),
            verdict: data.verdict,
            riskScore: Number(data.riskScore) || 0,
            threatTypes: String(data.threatTypes || 'None').slice(0, 200),
            summary: String(data.summary || '').slice(0, 600),
            sslValid: Boolean(data.sslValid),
            createdAt: serverTimestamp(),
          });
        } catch (fsErr) {
          handleFirestoreError(fsErr, OperationType.CREATE, `${path}/${scanId}`);
        }
      }
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Gagal memindai URL.');
    } finally {
      setScanning(false);
    }
  };

  const handleRefreshEdgeTelemetry = async () => {
    if (!user || !isAdminUser || subdomains.length === 0) return;
    setSimulatingTraffic(true);
    try {
      for (const sub of subdomains.slice(0, 15)) {
        if (sub.status === 'suspended') continue;
        const t0 = performance.now();
        await fetch(apiUrl('/api/dns/check'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ subdomain: sub.subdomain }),
        });
        const measuredLatency = Math.max(8, Math.round(performance.now() - t0));

        try {
          await updateDoc(doc(db, 'subdomains', sub.id), {
            requests24h: sub.requests24h + 1,
            bandwidthMb24h: Number((sub.bandwidthMb24h + 0.04).toFixed(2)),
            latencyMs: measuredLatency,
            updatedAt: serverTimestamp(),
          });
        } catch (fsErr) {
          handleFirestoreError(fsErr, OperationType.UPDATE, `subdomains/${sub.id}`);
        }
      }
    } finally {
      setSimulatingTraffic(false);
    }
  };

  const handleToggleSubdomainStatus = async (
    sub: SubdomainDoc,
    nextStatus: SubdomainDoc['status']
  ) => {
    if (!isAdminUser || !user || togglingSubId === sub.id) return;
    setTogglingSubId(sub.id);
    setAdminModerationFeedback(null);
    const targetProxied = nextStatus === 'suspended';

    try {
      const childSnap = await getDocs(collection(db, `subdomains/${sub.id}/records`));
      const childRecords = childSnap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          cfRecordId: String(data.cfRecordId || ''),
          host: String(data.host || '@'),
          type: String(data.type || 'A'),
          content: String(data.content || ''),
          ttl: Number(data.ttl) || 3600,
        };
      });

      const idToken = await user.getIdToken();
      const proxyRes = await fetch('/api/dns/admin/subdomain-proxy', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          subdomainPrefix: sub.subdomain,
          fullDomain: sub.fullDomain,
          proxied: targetProxied,
          primaryRecord: {
            cfRecordId: sub.cfRecordId,
            recordType: sub.recordType,
            targetValue: sub.targetValue,
            ttl: sub.ttl,
          },
          childRecords,
        }),
      });
      const proxyParsed = await safeJson(proxyRes);
      const proxyData = proxyParsed.data as {
        error?: string;
        message?: string;
        primaryCfRecordId?: string;
        childRecordIdMap?: Record<string, string>;
      } | null;

      if (!proxyRes.ok) {
        throw new Error(
          proxyData?.error ||
            'Gagal mengubah mode proxy DNS untuk subdomain tersebut di DNS Engine.'
        );
      }

      const nextPrimaryCfId =
        typeof proxyData?.primaryCfRecordId === 'string' && proxyData.primaryCfRecordId.trim()
          ? proxyData.primaryCfRecordId.trim().slice(0, 128)
          : sub.cfRecordId;

      await updateDoc(doc(db, 'subdomains', sub.id), {
        status: nextStatus,
        proxied: targetProxied,
        cfRecordId: nextPrimaryCfId,
        ttl: targetProxied ? 1 : sub.ttl > 1 ? sub.ttl : 3600,
        updatedAt: serverTimestamp(),
      });

      const childIdMap: Record<string, string> =
        proxyData?.childRecordIdMap && typeof proxyData.childRecordIdMap === 'object'
          ? proxyData.childRecordIdMap
          : {};

      for (const childDoc of childSnap.docs) {
        const cData = childDoc.data();
        const cType = String(cData.type || '').toUpperCase();
        if (['A', 'AAAA', 'CNAME'].includes(cType)) {
          const updatedCfId =
            typeof childIdMap[childDoc.id] === 'string' && childIdMap[childDoc.id].trim()
              ? childIdMap[childDoc.id].trim().slice(0, 128)
              : String(cData.cfRecordId || '').slice(0, 128);
          await updateDoc(doc(db, `subdomains/${sub.id}/records`, childDoc.id), {
            proxied: targetProxied,
            ttl: targetProxied ? 1 : Number(cData.ttl) > 1 ? Number(cData.ttl) : 3600,
            cfRecordId: updatedCfId,
            updatedAt: serverTimestamp(),
          });
        }
      }

      setAdminModerationFeedback({
        type: 'success',
        text:
          proxyData?.message ||
          (targetProxied
            ? `Subdomain ${sub.fullDomain} berhasil disuspend dan seluruh record A/AAAA/CNAME diubah ke proxied: true.`
            : `Subdomain ${sub.fullDomain} diaktifkan kembali dan seluruh record A/AAAA/CNAME dikembalikan ke proxied: false (DNS Only).`),
      });
    } catch (err) {
      setAdminModerationFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Terjadi kesalahan saat memperbarui status suspend & proxy DNS.',
      });
    } finally {
      setTogglingSubId(null);
    }
  };

  const filteredSubdomains = useMemo(() => {
    return userOwnedSubdomains.filter((s) => {
      const q = searchQuery.trim().toLowerCase();
      return (
        !q ||
        s.fullDomain.toLowerCase().includes(q) ||
        s.targetValue.toLowerCase().includes(q) ||
        s.ownerEmail.toLowerCase().includes(q)
      );
    });
  }, [userOwnedSubdomains, searchQuery]);

  const hasReachedFreeQuota = currentPlan === 'free' && userOwnedSubdomains.length >= 1;
  const isConsoleRoute =
    routePage === 'dashboard' || routePage === 'scanner' || routePage === 'admin';

  const maskedToken = personalApiToken
    ? showTokenRaw
      ? personalApiToken
      : `${personalApiToken.slice(0, 14)}${'•'.repeat(Math.max(12, personalApiToken.length - 18))}${personalApiToken.slice(-4)}`
    : '';

  const renderMainContent = () => (
    <>
      {/* VIEW 1: LANDING PAGE */}
      {routePage === 'landing' && (
        <LandingPage
          rootDomain={dnsStatus.rootDomain}
          onSearchSubdomain={(q) => navigateTo('check', q)}
          onNavigateToConsole={() => navigateTo('dashboard')}
          onNavigateToCheck={() => navigateTo('check')}
          onOpenUpgradeModal={() => setShowUpgradeModal(true)}
        />
      )}

      {/* VIEW 2: CHECK DOMAIN PAGE */}
      {routePage === 'check' && (
        <CheckSubdomainPage
          rootDomain={dnsStatus.rootDomain}
          initialQuery={checkInitialQuery}
          userEmail={user?.email}
          userPlan={currentPlan}
          userSubdomains={userOwnedSubdomains}
          personalApiToken={personalApiToken}
          onClaimSubdomain={provisionSubdomainCore}
          onOpenUpgradeModal={() => setShowUpgradeModal(true)}
          onLoginGoogle={handleGoogleLogin}
          onVisitDomain={(prefix) => navigateTo('visit', prefix)}
        />
      )}

      {/* VIEW 3: VISIT SUBDOMAIN DEFAULT VIEWER */}
      {routePage === 'visit' && (
        <SubdomainVisitPage
          domainQuery={visitDomainQuery}
          rootDomain={dnsStatus.rootDomain}
          onConnectNow={(sub) => {
            navigateTo('dashboard');
            if (sub) setSelectedSubdomainForDns(sub);
          }}
          onRegisterNow={(prefix) => navigateTo('check', prefix)}
          onBackHome={() => navigateTo('dashboard')}
        />
      )}

      {/* VIEW 4: DASHBOARD DNS CONSOLE */}
      {routePage === 'dashboard' && (
        <div className="flex-1 bg-[#050816] aurora-page-glow text-[#F4F7FF] py-8 sm:py-10 px-4 sm:px-6 lg:px-10">
          {!user ? (
            <div className="max-w-md mx-auto my-12 rounded-2xl overflow-hidden shadow-2xl shadow-blue-950/50 border border-blue-300/20">
              <div className="cobalt-card-bg p-6 sm:p-7 text-center text-white space-y-3">
                <div className="w-12 h-12 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center mx-auto">
                  <Lock className="w-5 h-5 text-white" />
                </div>
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
                  Masuk ke Dashboard DNS
                </h1>
              </div>
              <div className="bg-white text-[#050816] p-6 sm:p-7 text-center space-y-5">
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  Gunakan akun Google Anda untuk mengaktifkan Personal Security Token dan mengelola
                  subdomain{' '}
                  <span className="font-mono font-semibold text-[#2563EB]">
                    .{dnsStatus.rootDomain}
                  </span>
                  .
                </p>
                <button
                  type="button"
                  onClick={handleGoogleLogin}
                  className="w-full py-3 px-5 bg-[#091230] text-white text-xs font-semibold rounded-lg hover:bg-[#132252] transition-colors"
                >
                  Masuk dengan Google
                </button>
              </div>
            </div>
          ) : (
            <div className="max-w-6xl mx-auto space-y-7">
              {/* Page Heading */}
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-blue-300/15">
                <div className="space-y-1">
                  <div className="text-xs font-mono text-blue-300">
                    Zona .{dnsStatus.rootDomain}
                  </div>
                  <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
                    Subdomain &amp; Manajemen DNS
                  </h1>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  {currentPlan === 'free' && (
                    <button
                      type="button"
                      onClick={() => setShowUpgradeModal(true)}
                      className="px-4 py-2 text-xs font-semibold bg-white text-[#050816] hover:bg-blue-50 rounded-lg transition-colors whitespace-nowrap"
                    >
                      Upgrade Pro · Rp 10rb
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={logoutUser}
                    className="lg:hidden inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#050816] bg-[#DCE3FF] hover:bg-white rounded-lg transition-colors whitespace-nowrap"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Keluar</span>
                  </button>
                </div>
              </div>

              {/* 4-Column KPI Strip using Landing Page Card Surfaces (Cobalt / White / Periwinkle / White) */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
                <div
                  data-aos="fade-up"
                  data-aos-delay="0"
                  className="p-4 sm:p-5 rounded-2xl cobalt-card-bg border border-blue-300/25 text-white shadow-lg shadow-blue-950/40 space-y-1"
                >
                  <div className="text-xs text-blue-100/85 font-medium">Subdomain Aktif</div>
                  <div className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-white">
                    {userOwnedSubdomains.length}
                  </div>
                  <div className="text-[11px] font-mono text-blue-100/80">
                    {currentPlan === 'unlimited' ? 'Kuota Unlimited' : 'Maksimal 1 Gratis'}
                  </div>
                </div>

                <div
                  data-aos="fade-up"
                  data-aos-delay="60"
                  className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200 text-[#050816] shadow-lg shadow-blue-950/30 space-y-1"
                >
                  <div className="text-xs text-slate-500 font-medium">Paket Akun</div>
                  <div className="text-xl sm:text-2xl font-bold font-display text-[#050816]">
                    {currentPlan === 'unlimited' ? 'Pro Unlimited' : 'Starter'}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 truncate">
                    {currentPlan === 'unlimited'
                      ? userPlanDoc?.proExpiresAt || 'Aktif'
                      : 'Rp 0 / selamanya'}
                  </div>
                </div>

                <div
                  data-aos="fade-up"
                  data-aos-delay="120"
                  className="p-4 sm:p-5 rounded-2xl bg-[#DCE3FF] border border-blue-200 text-[#050816] shadow-lg shadow-blue-950/30 space-y-1"
                >
                  <div className="text-xs text-slate-700 font-medium">Status DNS Engine</div>
                  <div className="text-xl sm:text-2xl font-bold font-display text-[#1D4ED8]">
                    {dnsStatus.liveConfigured ? 'Terhubung' : 'Siaga'}
                  </div>
                  <div className="text-[11px] font-mono text-slate-700 truncate">
                    {dnsStatus.rootDomain}
                  </div>
                </div>

                <div
                  data-aos="fade-up"
                  data-aos-delay="180"
                  className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200 text-[#050816] shadow-lg shadow-blue-950/30 space-y-1"
                >
                  <div className="text-xs text-slate-500 font-medium">Routing Mode</div>
                  <div className="text-xl sm:text-2xl font-bold font-display text-[#2563EB]">
                    DNS Only
                  </div>
                  <div className="text-[11px] font-mono text-slate-500">
                    Anti-bentrok Hosting &amp; VPS
                  </div>
                </div>
              </div>

              {isAccountSuspended && (
                <div className="p-4 sm:p-5 bg-rose-50 border border-rose-200 rounded-2xl shadow-lg shadow-blue-950/30 flex items-center gap-3 text-xs sm:text-sm text-rose-900">
                  <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0" />
                  <span className="font-medium">
                    Akun Anda sedang ditangguhkan oleh Administrator. Pembuatan dan perubahan DNS
                    dinonaktifkan sementara.
                  </span>
                </div>
              )}

              {/* Admin-Only Upstream DNS Engine Connection Panel */}
              {isAdminUser && (
                <section
                  data-aos="fade-up"
                  className={`p-5 sm:p-6 rounded-2xl border shadow-xl shadow-blue-950/30 space-y-4 ${
                    dnsStatus.liveConfigured
                      ? 'bg-[#DCE3FF] border-blue-200 text-[#050816]'
                      : 'bg-white border-slate-200 text-[#050816]'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm font-bold text-[#050816]">
                        <span>Koneksi Server DNS Utama (.{dnsStatus.rootDomain})</span>
                        <span aria-hidden="true" className="text-slate-400">
                          ·
                        </span>
                        <span
                          className={`text-xs font-mono font-semibold ${
                            dnsStatus.liveConfigured ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {dnsStatus.liveConfigured ? 'Terhubung Langsung' : 'Perlu Kredensial API'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-700 leading-relaxed">
                        {dnsStatus.liveConfigured
                          ? `Terhubung ke zona ${dnsStatus.rootDomain}. Setiap record pengguna disinkronkan dalam mode DNS Only secara otomatis.`
                          : dnsStatus.upstreamError
                          ? `Server DNS menolak token saat ini (${dnsStatus.upstreamError}). Perbarui API Token dan Zone ID di bawah.`
                          : 'Masukkan API Token (izin Zone → DNS → Edit) dan Zone ID untuk mengaktifkan sinkronisasi langsung.'}
                      </p>
                    </div>

                    {dnsStatus.liveConfigured && !showAdminCredsForm && (
                      <button
                        type="button"
                        onClick={() => setShowAdminCredsForm(true)}
                        className="px-3.5 py-2 text-xs font-semibold bg-white border border-blue-200 text-[#091230] hover:bg-blue-50 rounded-lg shrink-0 whitespace-nowrap transition-colors"
                      >
                        Ubah Kredensial DNS
                      </button>
                    )}
                  </div>

                  {adminCredsFeedback && (
                    <div
                      className={`p-3 rounded-xl border text-xs font-medium ${
                        adminCredsFeedback.type === 'success'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          : 'bg-rose-50 border-rose-200 text-rose-900'
                      }`}
                    >
                      {adminCredsFeedback.text}
                    </div>
                  )}

                  {(!dnsStatus.liveConfigured || showAdminCredsForm) && (
                    <form
                      onSubmit={handleSaveAdminDnsCredentials}
                      className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end pt-1"
                    >
                      <div className="md:col-span-5">
                        <label className="block text-xs font-medium text-slate-700 mb-1.5">
                          DNS API Token (Izin: Zone → DNS → Edit)
                        </label>
                        <input
                          type="password"
                          value={adminDnsTokenInput}
                          onChange={(e) => setAdminDnsTokenInput(e.target.value)}
                          placeholder="Masukkan API Token DNS Anda"
                          required
                          className="w-full px-3 py-2.5 text-xs font-mono bg-white border border-slate-300 rounded-lg text-[#050816] placeholder:text-slate-400 focus:border-[#2563EB] focus:outline-none"
                        />
                      </div>

                      <div className="md:col-span-4">
                        <label className="block text-xs font-medium text-slate-700 mb-1.5">
                          Zone ID ({dnsStatus.rootDomain})
                        </label>
                        <input
                          type="text"
                          value={adminDnsZoneInput}
                          onChange={(e) => setAdminDnsZoneInput(e.target.value)}
                          placeholder="Masukkan Zone ID 32 karakter"
                          required
                          className="w-full px-3 py-2.5 text-xs font-mono bg-white border border-slate-300 rounded-lg text-[#050816] placeholder:text-slate-400 focus:border-[#2563EB] focus:outline-none"
                        />
                      </div>

                      <div className="md:col-span-3">
                        <button
                          type="submit"
                          disabled={savingAdminCreds}
                          className="w-full py-2.5 px-4 bg-[#091230] text-white text-xs font-semibold rounded-lg hover:bg-[#132252] disabled:opacity-50 transition-colors whitespace-nowrap"
                        >
                          {savingAdminCreds ? 'Memverifikasi...' : 'Simpan & Hubungkan'}
                        </button>
                      </div>
                    </form>
                  )}
                </section>
              )}

              {/* Personal API Security Token Panel — Ice Periwinkle Card */}
              <section
                data-aos="fade-up"
                className="bg-[#DCE3FF] border border-blue-200 text-[#050816] rounded-2xl p-5 sm:p-6 shadow-xl shadow-blue-950/30 space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-sm font-bold text-[#050816]">
                      <KeyRound className="w-4 h-4 text-[#1D4ED8]" />
                      <span>Personal API Security Token</span>
                    </div>
                    <p className="text-xs text-slate-700 leading-relaxed">
                      Otomatis aktif saat login Google. Setiap request API diverifikasi untuk
                      status akun (Gratis/Pro), sisa kuota domain, dan rate limit anti-abuse.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowTokenRaw((prev) => !prev)}
                      disabled={!personalApiToken}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white border border-blue-200 text-[#091230] hover:bg-blue-50 rounded-lg transition-colors whitespace-nowrap"
                    >
                      {showTokenRaw ? (
                        <>
                          <EyeOff className="w-3.5 h-3.5" />
                          <span>Sembunyikan</span>
                        </>
                      ) : (
                        <>
                          <Eye className="w-3.5 h-3.5" />
                          <span>Tampilkan</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={handleCopyToken}
                      disabled={!personalApiToken}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white border border-blue-200 text-[#091230] hover:bg-blue-50 rounded-lg transition-colors whitespace-nowrap"
                    >
                      {copiedToken ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Tersalin</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Salin</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => user && fetchOrRotateSecurityToken(user, true)}
                      disabled={rotatingToken}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#091230] text-white hover:bg-[#132252] rounded-lg transition-colors whitespace-nowrap"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${rotatingToken ? 'animate-spin' : ''}`} />
                      <span>{rotatingToken ? 'Memutar...' : 'Putar Token'}</span>
                    </button>
                  </div>
                </div>

                <div className="px-4 py-3 bg-white border border-blue-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2 font-mono text-xs">
                  <div className="text-[#091230] font-semibold break-all">
                    {maskedToken || 'Menginisialisasi token keamanan akun...'}
                  </div>
                  <div className="text-[11px] text-[#2563EB] font-semibold shrink-0">
                    X-Shrtdomain-Token {tokenUpdatedAt ? '· Tersimpan di Firestore' : ''}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-700 pt-1">
                  <span>
                    Tier API:{' '}
                    <strong className="text-[#091230]">
                      {currentPlan === 'unlimited' ? 'Pro Unlimited' : 'Starter Gratis'}
                    </strong>{' '}
                    · Kuota Domain:{' '}
                    <strong className="text-[#1D4ED8]">
                      {currentPlan === 'unlimited'
                        ? 'Tak Terbatas'
                        : `${Math.max(0, 1 - userOwnedSubdomains.length)}/1 Tersisa`}
                    </strong>
                  </span>
                  <span className="text-emerald-800 font-semibold">
                    Anti-Abuse Guard ·{' '}
                    {currentPlan === 'unlimited' ? '60 req/menit' : '10 req/menit'}
                  </span>
                </div>
              </section>

              {hasReachedFreeQuota && !isAccountSuspended && (
                <div className="p-5 cobalt-card-bg border border-blue-300/30 rounded-2xl shadow-xl shadow-blue-950/40 flex flex-col md:flex-row md:items-center justify-between gap-4 text-white">
                  <div className="text-xs sm:text-sm text-blue-50 leading-relaxed">
                    Kuota 1 subdomain gratis telah terpakai (
                    <span className="font-mono text-white font-semibold">
                      {userOwnedSubdomains[0]?.fullDomain}
                    </span>
                    ). Upgrade ke <strong className="text-white">Rp 10.000/bulan</strong> untuk
                    membuat subdomain tanpa batas.
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowUpgradeModal(true)}
                    className="px-4 py-2.5 bg-white text-[#050816] text-xs font-semibold rounded-lg hover:bg-blue-50 transition-colors whitespace-nowrap shrink-0"
                  >
                    Upgrade Unlimited
                  </button>
                </div>
              )}

              {/* Generate Subdomain Form — Crisp Pure White Card */}
              <section
                data-aos="fade-up"
                className="bg-white border border-slate-200 text-[#050816] rounded-2xl p-5 sm:p-6 shadow-xl shadow-blue-950/30 space-y-5"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <h2 className="text-base font-bold text-[#050816]">
                      Buat Subdomain Baru (.{dnsStatus.rootDomain})
                    </h2>
                    <div className="text-xs text-slate-600">
                      Kosongkan target untuk Wildcard (*) Parking · Record A/CNAME otomatis mode DNS
                      Only agar langsung masuk ke server hosting · TXT auto-hapus 64 jam
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigateTo('check')}
                    className="text-xs font-semibold text-[#2563EB] hover:text-[#1D4ED8] transition-colors self-start sm:self-auto whitespace-nowrap"
                  >
                    Cek Ketersediaan →
                  </button>
                </div>

                {claimFeedback && (
                  <div
                    className={`p-3.5 rounded-xl border text-xs font-medium flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      claimFeedback.type === 'success'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : 'bg-rose-50 border-rose-200 text-rose-900'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      {claimFeedback.type === 'success' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                      )}
                      <span>{claimFeedback.text}</span>
                    </div>
                    {claimFeedback.createdPrefix && (
                      <button
                        type="button"
                        onClick={() => navigateTo('visit', claimFeedback.createdPrefix)}
                        className="px-3 py-1.5 bg-[#091230] text-white font-semibold text-xs rounded-lg hover:bg-[#132252] shrink-0 whitespace-nowrap"
                      >
                        Kunjungi Domain
                      </button>
                    )}
                  </div>
                )}

                <form
                  onSubmit={handleClaimSubdomainForm}
                  className="grid grid-cols-1 md:grid-cols-12 gap-3.5 items-end"
                >
                  <div className="md:col-span-4">
                    <label className="block text-xs font-medium text-slate-600 mb-1.5">
                      Subdomain
                    </label>
                    <div className="flex items-center bg-[#F4F6FB] border border-slate-200 rounded-lg focus-within:border-[#2563EB] focus-within:bg-white overflow-hidden transition-colors">
                      <input
                        type="text"
                        value={claimPrefix}
                        onChange={(e) => setClaimPrefix(e.target.value)}
                        placeholder="nama-subdomain"
                        required
                        className="w-full px-3 py-2.5 text-xs font-mono bg-transparent text-[#050816] placeholder:text-slate-400 focus:outline-none min-w-0"
                      />
                      <span className="px-3 py-2.5 text-xs font-mono font-semibold text-[#1E3A8A] bg-[#DCE3FF] border-l border-blue-200 whitespace-nowrap">
                        .{dnsStatus.rootDomain}
                      </span>
                    </div>
                  </div>

                  <div className="md:col-span-2">
                    <label className="block text-xs font-medium text-slate-600 mb-1.5">
                      Tipe Record
                    </label>
                    <select
                      value={claimRecordType}
                      onChange={(e) => setClaimRecordType(e.target.value as PrimaryRecordType)}
                      className="w-full px-3 py-2.5 text-xs font-mono bg-[#F4F6FB] border border-slate-200 rounded-lg text-[#050816] focus:border-[#2563EB] focus:bg-white focus:outline-none"
                    >
                      <option value="CNAME">CNAME</option>
                      <option value="A">A (IPv4)</option>
                      <option value="AAAA">AAAA (IPv6)</option>
                      <option value="TXT">TXT</option>
                    </select>
                  </div>

                  <div className="md:col-span-4">
                    <label className="block text-xs font-medium text-slate-600 mb-1.5">
                      Target Web / IP (Opsional · DNS Only)
                    </label>
                    <input
                      type="text"
                      value={claimTarget}
                      onChange={(e) => setClaimTarget(e.target.value)}
                      placeholder="Kosongkan = Parking · atau cname.hosting-anda.com"
                      className="w-full px-3 py-2.5 text-xs font-mono bg-[#F4F6FB] border border-slate-200 rounded-lg text-[#050816] placeholder:text-slate-400 focus:border-[#2563EB] focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div className="md:col-span-2">
                    <button
                      type="submit"
                      disabled={claiming || isAccountSuspended || !personalApiToken}
                      className="w-full py-2.5 px-4 bg-[#091230] text-white text-xs font-semibold rounded-lg hover:bg-[#132252] disabled:opacity-50 transition-colors whitespace-nowrap"
                    >
                      {claiming ? 'Memproses...' : 'Generate'}
                    </button>
                  </div>
                </form>
              </section>

              {/* User Subdomains List — Crisp Pure White Card */}
              <section
                data-aos="fade-up"
                className="bg-white border border-slate-200 text-[#050816] rounded-2xl shadow-xl shadow-blue-950/30 overflow-hidden"
              >
                <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-[#050816]">Subdomain Saya</h2>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Kelola target DNS Only, sinkronisasi langsung, atau hapus subdomain kapan saja.
                    </p>
                  </div>
                  <div className="relative w-full sm:w-64">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Cari subdomain..."
                      className="w-full pl-8 pr-3 py-2 text-xs bg-[#F4F6FB] border border-slate-200 rounded-lg text-[#050816] placeholder:text-slate-400 focus:border-[#2563EB] focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>

                {loadingSubdomains ? (
                  <div className="p-10 text-center text-xs text-slate-500">
                    Memuat daftar subdomain...
                  </div>
                ) : filteredSubdomains.length === 0 ? (
                  <div className="p-10 text-center space-y-2">
                    <div className="text-sm font-semibold text-[#050816]">
                      Belum ada subdomain aktif
                    </div>
                    <p className="text-xs text-slate-500">
                      Gunakan formulir di atas untuk mendaftarkan subdomain gratis Anda.
                    </p>
                  </div>
                ) : (
                  <>
                    {/* Mobile Card View — Landing Page Style Cards */}
                    <div className="md:hidden p-4 space-y-3.5 bg-[#F4F6FB]">
                      {filteredSubdomains.map((sub, idx) => {
                        const isUnconnected =
                          !sub.targetValue ||
                          sub.targetValue === 'parking' ||
                          sub.targetValue === dnsStatus.rootDomain;
                        const isPeriwinkle = idx % 2 === 1;
                        return (
                          <div
                            key={sub.id}
                            className={`p-4 rounded-2xl border space-y-3.5 ${
                              isPeriwinkle
                                ? 'bg-[#DCE3FF] border-blue-200 text-[#050816]'
                                : 'bg-white border-slate-200 text-[#050816]'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="font-display text-lg font-bold tracking-tight text-[#050816] break-all leading-snug">
                                  {sub.subdomain}
                                  <span className="text-[#2563EB]">.{dnsStatus.rootDomain}</span>
                                </div>
                                <div className="text-xs font-mono text-slate-600 mt-1 break-all">
                                  {isUnconnected ? (
                                    <span className="text-amber-700 font-medium">
                                      Wildcard (*) Parking → /parking/{sub.subdomain}
                                    </span>
                                  ) : (
                                    <span>
                                      <strong className="text-[#1D4ED8]">{sub.recordType}</strong> →{' '}
                                      {sub.targetValue} (DNS Only)
                                    </span>
                                  )}
                                </div>
                              </div>
                              <span
                                className={`text-xs font-mono font-semibold shrink-0 ${
                                  sub.status === 'active'
                                    ? 'text-emerald-700'
                                    : sub.status === 'flagged'
                                    ? 'text-amber-700'
                                    : 'text-rose-600'
                                }`}
                              >
                                {sub.status}
                              </span>
                            </div>

                            <div className="grid grid-cols-2 gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => setSelectedSubdomainForDns(sub)}
                                disabled={sub.status === 'suspended' || isAccountSuspended}
                                className="min-h-[40px] px-3 py-2 bg-[#091230] text-white text-xs font-semibold rounded-lg hover:bg-[#132252] disabled:opacity-40 transition-colors"
                              >
                                Hubungkan DNS
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSyncSubdomainToDns(sub)}
                                disabled={syncingSubId === sub.id || isAccountSuspended}
                                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-[#2563EB] text-white hover:bg-[#1D4ED8] text-xs font-semibold rounded-lg transition-colors"
                              >
                                <RefreshCw
                                  className={`w-3.5 h-3.5 ${
                                    syncingSubId === sub.id ? 'animate-spin' : ''
                                  }`}
                                />
                                <span>{syncingSubId === sub.id ? 'Sync...' : 'Push DNS'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => navigateTo('visit', sub.subdomain)}
                                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-white border border-slate-200 text-[#050816] hover:bg-slate-50 text-xs font-semibold rounded-lg transition-colors"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                                <span>Kunjungi</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteSubdomain(sub)}
                                disabled={deletingSubId === sub.id}
                                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-rose-50 border border-rose-200 text-rose-700 hover:bg-rose-100 text-xs font-semibold rounded-lg disabled:opacity-40 transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>{deletingSubId === sub.id ? 'Menghapus...' : 'Hapus'}</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Desktop High-Density Table */}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 bg-[#F4F6FB] text-slate-600 font-semibold">
                            <th className="py-3 px-5">Subdomain</th>
                            <th className="py-3 px-4">Koneksi shrtdomain DNS</th>
                            <th className="py-3 px-4">Status</th>
                            <th className="py-3 px-5 text-right">Aksi</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {filteredSubdomains.map((sub) => {
                            const isUnconnected =
                              !sub.targetValue ||
                              sub.targetValue === 'parking' ||
                              sub.targetValue === dnsStatus.rootDomain;
                            return (
                              <tr
                                key={sub.id}
                                className="hover:bg-slate-50 transition-colors"
                              >
                                <td className="py-3.5 px-5 font-mono font-semibold text-[#050816]">
                                  {sub.subdomain}
                                  <span className="text-[#2563EB]">.{dnsStatus.rootDomain}</span>
                                </td>
                                <td className="py-3.5 px-4 font-mono">
                                  {isUnconnected ? (
                                    <span className="text-amber-700 font-medium">
                                      Wildcard (*) Parking → /parking/{sub.subdomain}
                                    </span>
                                  ) : (
                                    <span>
                                      <span className="text-[#2563EB] font-bold">
                                        {sub.recordType}
                                      </span>
                                      <span className="mx-1.5 text-slate-400">→</span>
                                      <span className="text-slate-700">{sub.targetValue}</span>
                                    </span>
                                  )}
                                </td>
                                <td className="py-3.5 px-4 font-mono">
                                  <div className="space-y-0.5">
                                    <div
                                      className={`font-semibold ${
                                        sub.status === 'active'
                                          ? 'text-emerald-700'
                                          : sub.status === 'flagged'
                                          ? 'text-amber-700'
                                          : 'text-rose-600'
                                      }`}
                                    >
                                      {sub.status}
                                    </div>
                                    <div className="text-[11px] text-slate-500">
                                      {isUnconnected || sub.cfRecordId === 'wildcard_parking'
                                        ? 'Wildcard fallback'
                                        : sub.cfRecordId.startsWith('cf_edge_') ||
                                          sub.cfRecordId.startsWith('shrt_rec_')
                                        ? 'Perlu Push DNS'
                                        : `DNS Only · ${sub.cfRecordId.slice(0, 8)}...`}
                                    </div>
                                  </div>
                                </td>
                                <td className="py-3.5 px-5 text-right">
                                  <div className="inline-flex items-center justify-end gap-2">
                                    <button
                                      type="button"
                                      onClick={() => handleSyncSubdomainToDns(sub)}
                                      disabled={syncingSubId === sub.id || isAccountSuspended}
                                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-[#DCE3FF] hover:bg-blue-200 text-[#1E3A8A] rounded-lg font-semibold transition-colors whitespace-nowrap"
                                      title="Push / Sinkronkan record DNS Only ke server DNS"
                                    >
                                      <RefreshCw
                                        className={`w-3 h-3 ${
                                          syncingSubId === sub.id ? 'animate-spin' : ''
                                        }`}
                                      />
                                      <span>
                                        {syncingSubId === sub.id ? 'Sync...' : 'Push DNS'}
                                      </span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => navigateTo('visit', sub.subdomain)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#F4F6FB] border border-slate-200 hover:bg-slate-100 text-[#050816] font-medium rounded-lg transition-colors whitespace-nowrap"
                                    >
                                      <ExternalLink className="w-3 h-3" />
                                      <span>Kunjungi</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setSelectedSubdomainForDns(sub)}
                                      disabled={sub.status === 'suspended' || isAccountSuspended}
                                      className="px-3 py-1.5 bg-[#091230] text-white font-semibold rounded-lg hover:bg-[#132252] disabled:opacity-40 transition-colors whitespace-nowrap"
                                    >
                                      Hubungkan DNS
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteSubdomain(sub)}
                                      disabled={deletingSubId === sub.id}
                                      className="p-1.5 text-rose-600 hover:bg-rose-50 disabled:opacity-40 rounded-lg transition-colors"
                                      title="Hapus Subdomain"
                                      aria-label={`Hapus ${sub.fullDomain}`}
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </section>

              {/* Per-Account Payment History & Invoice Section — Crisp Pure White Card */}
              <section
                data-aos="fade-up"
                className="bg-white border border-slate-200 text-[#050816] rounded-2xl shadow-xl shadow-blue-950/30 overflow-hidden"
              >
                <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-[#050816]">
                      Riwayat Pembayaran &amp; Invoice Akun ({user.email})
                    </h2>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Daftar transaksi upgrade Pro Unlimited khusus untuk akun Anda beserta dokumen
                      invoice resminya.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowUpgradeModal(true)}
                    className="px-3.5 py-2 bg-[#DCE3FF] hover:bg-blue-200 text-[#1E3A8A] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap self-start sm:self-auto"
                  >
                    + Buat Transaksi QRIS
                  </button>
                </div>

                {loadingUserPayments ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    Memuat riwayat pembayaran...
                  </div>
                ) : userPayments.length === 0 ? (
                  <div className="p-8 text-center space-y-2">
                    <div className="text-sm font-semibold text-[#050816]">
                      Belum ada riwayat transaksi pembayaran di akun ini
                    </div>
                    <p className="text-xs text-slate-500">
                      Transaksi pembayaran QRIS dan invoice Anda akan otomatis tercatat di sini saat
                      Anda melakukan upgrade ke Pro Unlimited.
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-[#F4F6FB] text-slate-600 font-semibold">
                          <th className="py-3 px-4">No. Invoice (Ref ID)</th>
                          <th className="py-3 px-4">Tanggal</th>
                          <th className="py-3 px-4">Metode</th>
                          <th className="py-3 px-4 text-right">Total Bayar</th>
                          <th className="py-3 px-4">Status</th>
                          <th className="py-3 px-4 text-right">Invoice</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {userPayments.map((tx) => {
                          const dateStr =
                            tx.createdAt && typeof tx.createdAt.toDate === 'function'
                              ? tx.createdAt.toDate().toLocaleString('id-ID', {
                                  day: '2-digit',
                                  month: 'short',
                                  year: 'numeric',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })
                              : tx.expired || '-';
                          const isCheckingThis = checkingTxRefId === tx.refId;
                          return (
                            <tr key={tx.id} className="hover:bg-slate-50 transition-colors">
                              <td className="py-3.5 px-4 font-mono font-semibold text-[#050816]">
                                <div>#{tx.refId}</div>
                                {tx.trxReference && tx.trxReference !== tx.refId && (
                                  <div className="text-[11px] text-slate-500 font-normal">
                                    Ref: {tx.trxReference}
                                  </div>
                                )}
                              </td>
                              <td className="py-3.5 px-4 font-mono tabular-nums text-slate-600">
                                {dateStr}
                              </td>
                              <td className="py-3.5 px-4 font-mono text-[#1D4ED8] font-semibold">
                                {tx.paymentMethod}
                              </td>
                              <td className="py-3.5 px-4 text-right font-mono tabular-nums font-bold text-[#050816]">
                                Rp {Number(tx.totalBayar || tx.nominal || 10000).toLocaleString('id-ID')}
                              </td>
                              <td className="py-3.5 px-4 font-mono">
                                <span
                                  className={`font-bold uppercase ${
                                    tx.statusPembayaran === 'paid'
                                      ? 'text-emerald-700'
                                      : tx.statusPembayaran === 'pending'
                                      ? 'text-amber-700'
                                      : 'text-rose-600'
                                  }`}
                                >
                                  {tx.statusPembayaran === 'paid'
                                    ? 'LUNAS'
                                    : tx.statusPembayaran === 'pending'
                                    ? 'PENDING'
                                    : tx.statusPembayaran}
                                </span>
                              </td>
                              <td className="py-3.5 px-4 text-right">
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  {tx.statusPembayaran === 'pending' && (
                                    <button
                                      type="button"
                                      disabled={isCheckingThis}
                                      onClick={() => handleRefreshPaymentTxStatus(tx)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#DCE3FF] hover:bg-blue-200 text-[#1E3A8A] font-semibold rounded-lg transition-colors whitespace-nowrap"
                                    >
                                      <RefreshCw
                                        className={`w-3 h-3 ${isCheckingThis ? 'animate-spin' : ''}`}
                                      />
                                      <span>{isCheckingThis ? 'Cek...' : 'Cek Status'}</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => setSelectedInvoiceTx(tx)}
                                    className="px-3 py-1.5 bg-[#091230] text-white font-semibold rounded-lg hover:bg-[#132252] transition-colors whitespace-nowrap"
                                  >
                                    Lihat Invoice
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
      )}

      {/* VIEW 5: URL SCANNER */}
      {routePage === 'scanner' && (
        <div className="flex-1 bg-[#050816] aurora-page-glow text-[#F4F7FF] py-8 sm:py-10 px-4 sm:px-6 lg:px-10">
          <div className="max-w-4xl mx-auto space-y-6">
            <div data-aos="fade-up" className="space-y-1.5 pb-5 border-b border-blue-300/15">
              <div className="text-xs font-mono text-blue-300">Deteksi Ancaman Otomatis</div>
              <h1 className="font-display text-2xl sm:text-4xl font-bold text-white">
                URL Phishing &amp; Malware Scanner
              </h1>
              <p className="text-xs sm:text-sm text-blue-100/75">
                Periksa reputasi domain, resolusi DNS, dan indikasi phishing sebelum diarahkan ke
                subdomain Anda.
              </p>
            </div>

            <section
              data-aos="fade-up"
              data-aos-delay="80"
              className="bg-white border border-slate-200 text-[#050816] rounded-2xl p-5 sm:p-6 shadow-xl shadow-blue-950/30 space-y-4"
            >
              <form
                onSubmit={(e) => handleRunSecurityScan(e)}
                className="flex flex-col sm:flex-row gap-3"
              >
                <input
                  type="text"
                  value={scanUrlInput}
                  onChange={(e) => setScanUrlInput(e.target.value)}
                  placeholder={`Masukkan URL atau domain (misal: studio.${dnsStatus.rootDomain})`}
                  className="flex-1 px-4 py-2.5 text-sm font-mono bg-[#F4F6FB] border border-slate-200 rounded-lg text-[#050816] placeholder:text-slate-400 focus:border-[#2563EB] focus:bg-white focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={scanning}
                  className="px-6 py-2.5 bg-[#091230] text-white text-xs font-semibold rounded-lg hover:bg-[#132252] disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  {scanning ? 'Memindai...' : 'Pindai URL'}
                </button>
              </form>

              {scanError && (
                <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-xs font-medium text-rose-800">
                  {scanError}
                </div>
              )}

              {latestScanResult && (
                <div className="p-4 sm:p-5 bg-[#DCE3FF] border border-blue-200 text-[#050816] rounded-xl space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono font-bold text-[#050816] break-all">
                      {latestScanResult.targetUrl}
                    </span>
                    <span
                      className={`font-mono font-bold tabular-nums ${
                        latestScanResult.verdict === 'safe'
                          ? 'text-emerald-700'
                          : latestScanResult.verdict === 'suspicious'
                          ? 'text-amber-700'
                          : 'text-rose-700'
                      }`}
                    >
                      {latestScanResult.verdict.toUpperCase()} · Skor {latestScanResult.safetyScore}
                      /100
                    </span>
                  </div>
                  <div className="text-slate-700 leading-relaxed">
                    Kategori: <strong className="text-[#050816]">{latestScanResult.threatTypes}</strong> —{' '}
                    {latestScanResult.summary}
                  </div>
                </div>
              )}
            </section>

            <section
              data-aos="fade-up"
              data-aos-delay="140"
              className="bg-white border border-slate-200 text-[#050816] rounded-2xl shadow-xl shadow-blue-950/30 overflow-hidden"
            >
              <div className="p-4 sm:p-5 border-b border-slate-200">
                <h3 className="text-base font-bold text-[#050816]">Riwayat Pemindaian URL</h3>
              </div>
              {loadingScans ? (
                <div className="p-8 text-center text-xs text-slate-500">Memuat riwayat...</div>
              ) : scans.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  Belum ada riwayat pemindaian.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-[#F4F6FB] text-slate-600 font-semibold">
                        <th className="py-3 px-4">Target URL</th>
                        <th className="py-3 px-4">Verdict</th>
                        <th className="py-3 px-4">Temuan Ancaman</th>
                        <th className="py-3 px-4 text-right">Risiko</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {scans.map((sc) => (
                        <tr key={sc.id} className="hover:bg-slate-50">
                          <td className="py-3 px-4 font-mono font-semibold text-[#050816]">
                            {sc.targetUrl}
                          </td>
                          <td
                            className={`py-3 px-4 font-mono font-bold uppercase ${
                              sc.verdict === 'safe'
                                ? 'text-emerald-700'
                                : sc.verdict === 'suspicious'
                                ? 'text-amber-700'
                                : 'text-rose-600'
                            }`}
                          >
                            {sc.verdict}
                          </td>
                          <td className="py-3 px-4 text-slate-700">{sc.threatTypes}</td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#050816]">
                            {sc.riskScore}/100
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* VIEW 6: ADMIN TRAFFIC & MODERATION */}
      {routePage === 'admin' && (
        <div className="flex-1 bg-[#050816] aurora-page-glow text-[#F4F7FF] py-8 sm:py-10 px-4 sm:px-6 lg:px-10">
          {!isAdminUser ? (
            <div className="max-w-md mx-auto my-14 p-8 sm:p-10 bg-white border border-slate-200 text-[#050816] rounded-2xl shadow-2xl shadow-blue-950/40 text-center space-y-4">
              <div className="w-12 h-12 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-center mx-auto">
                <ShieldAlert className="w-6 h-6 text-rose-600" />
              </div>
              <h1 className="font-display text-2xl font-bold text-[#050816]">
                Akses Terbatas Khusus Administrator
              </h1>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                Pantauan trafik subdomain dan panel moderasi hanya tersedia untuk akun administrator
                resmi.
              </p>
              <button
                type="button"
                onClick={() => navigateTo('dashboard')}
                className="px-5 py-2.5 bg-[#091230] text-white text-xs font-semibold rounded-lg hover:bg-[#132252] transition-colors"
              >
                Kembali ke Dashboard
              </button>
            </div>
          ) : (
            <div className="max-w-6xl mx-auto space-y-7">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-blue-300/15">
                <div className="space-y-1">
                  <div className="text-xs font-mono text-blue-300">
                    Admin Console · {user?.email}
                  </div>
                  <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
                    Trafik Subdomain &amp; Moderasi Pengguna
                  </h1>
                </div>
                <button
                  type="button"
                  onClick={handleRefreshEdgeTelemetry}
                  disabled={simulatingTraffic || subdomains.length === 0}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold bg-white text-[#050816] rounded-lg hover:bg-blue-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${simulatingTraffic ? 'animate-spin' : ''}`} />
                  <span>Probe Trafik Real-Time</span>
                </button>
              </div>

              {/* 0. Admin Total Revenue Summary (Strictly Based on Successful Transactions Only) */}
              <section
                data-aos="fade-up"
                className="cobalt-card-bg border border-blue-300/25 text-white rounded-2xl p-5 sm:p-6 shadow-xl shadow-blue-950/40 space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-mono text-blue-200">
                      Ringkasan Finansial · Real-Time
                    </div>
                    <h2 className="font-display text-lg sm:text-xl font-bold text-white mt-0.5">
                      Total Pendapatan Berdasarkan Transaksi Sukses (QRIS Lunas)
                    </h2>
                  </div>
                  <span className="text-xs font-mono text-blue-100">
                    Hanya menghitung transaksi berstatus PAID
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="p-4 bg-white text-[#050816] rounded-xl border border-slate-200 space-y-1">
                    <div className="text-xs font-medium text-slate-500">
                      Total Pendapatan Bersih (Nominal Paket)
                    </div>
                    <div className="font-display text-2xl sm:text-3xl font-bold font-mono tabular-nums text-[#1D4ED8]">
                      Rp{' '}
                      {adminPaidTransactions
                        .reduce((acc, tx) => acc + (Number(tx.nominal) || 10000), 0)
                        .toLocaleString('id-ID')}
                    </div>
                    <div className="text-[11px] font-mono text-slate-500">
                      Akumulasi paket Pro yang sukses dibayar
                    </div>
                  </div>

                  <div className="p-4 bg-[#DCE3FF] text-[#050816] rounded-xl border border-blue-200 space-y-1">
                    <div className="text-xs font-medium text-slate-700">
                      Total Pembayaran Masuk (Termasuk Fee QRIS)
                    </div>
                    <div className="font-display text-2xl sm:text-3xl font-bold font-mono tabular-nums text-[#050816]">
                      Rp{' '}
                      {adminPaidTransactions
                        .reduce(
                          (acc, tx) => acc + (Number(tx.totalBayar) || Number(tx.nominal) || 10000),
                          0
                        )
                        .toLocaleString('id-ID')}
                    </div>
                    <div className="text-[11px] font-mono text-slate-700">
                      Total gross dari transaksi QRIS sukses
                    </div>
                  </div>

                  <div className="p-4 bg-white text-[#050816] rounded-xl border border-slate-200 space-y-1">
                    <div className="text-xs font-medium text-slate-500">
                      Jumlah Transaksi Sukses
                    </div>
                    <div className="font-display text-2xl sm:text-3xl font-bold font-mono tabular-nums text-emerald-700">
                      {adminPaidTransactions.length.toLocaleString('id-ID')}{' '}
                      <span className="text-sm font-normal text-slate-600">Transaksi</span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-500">
                      Status pembayaran terverifikasi lunas
                    </div>
                  </div>
                </div>
              </section>

              {/* 1. Real-Time Subdomain Traffic Chart — Crisp Pure White Card */}
              <section
                data-aos="fade-up"
                className="bg-white border border-slate-200 text-[#050816] rounded-2xl p-5 sm:p-6 shadow-xl shadow-blue-950/30 space-y-4"
              >
                <h2 className="text-base font-bold text-[#050816]">
                  Request HTTP &amp; Latensi Subdomain (.{dnsStatus.rootDomain})
                </h2>

                {subdomains.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    Belum ada subdomain terdaftar.
                  </div>
                ) : (
                  <div className="space-y-3.5">
                    {subdomains.map((sub) => {
                      const maxReq = Math.max(...subdomains.map((s) => s.requests24h || 1), 10);
                      const widthPercent = Math.min(
                        100,
                        Math.max(8, Math.round(((sub.requests24h || 1) / maxReq) * 100))
                      );
                      return (
                        <div key={sub.id} className="space-y-1.5">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs font-mono">
                            <span className="font-semibold text-[#050816] truncate">
                              {sub.fullDomain}{' '}
                              <span className="font-normal text-slate-500">({sub.ownerEmail})</span>
                            </span>
                            <span className="tabular-nums text-slate-600 shrink-0">
                              {sub.requests24h} req · {sub.bandwidthMb24h} MB · {sub.latencyMs} ms
                            </span>
                          </div>
                          <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-[#2563EB] rounded-full transition-transform duration-150 origin-left"
                              style={{ width: `${widthPercent}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* 1B. Admin WijayaPay QRIS Payment Gateway Configuration — Crisp Pure White Card */}
              <section
                data-aos="fade-up"
                data-aos-delay="50"
                className="bg-white border border-slate-200 text-[#050816] rounded-2xl p-5 sm:p-6 shadow-xl shadow-blue-950/30 space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-[#050816]">
                      Konfigurasi Payment Gateway WijayaPay (Khusus QRIS)
                    </h2>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Digunakan untuk pembuatan transaksi QRIS (<span className="font-mono">qr_string</span>) &amp; pengecekan status pembayaran Pro Unlimited dengan signature{' '}
                      <span className="font-mono text-[#1D4ED8]">
                        md5(code_merchant + api_key + ref_id)
                      </span>
                      .
                    </p>
                  </div>
                  <span
                    className={`text-xs font-mono font-semibold shrink-0 ${
                      wijayaConfigured ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {wijayaConfigured
                      ? 'QRIS Gateway Aktif (Server-Only · Rp 10.000/bln)'
                      : 'Perlu Kredensial Server'}
                  </span>
                </div>

                {wijayaCredsFeedback && (
                  <div
                    className={`p-3.5 rounded-xl border text-xs font-medium ${
                      wijayaCredsFeedback.type === 'success'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-rose-50 border-rose-200 text-rose-800'
                    }`}
                  >
                    {wijayaCredsFeedback.text}
                  </div>
                )}

                <form
                  onSubmit={handleSaveWijayaPayCredentials}
                  className="grid grid-cols-1 md:grid-cols-12 gap-3.5 items-end"
                >
                  <div className="md:col-span-3">
                    <label className="block text-xs font-medium text-slate-600 mb-1.5">
                      Code Merchant (code_merchant)
                    </label>
                    <input
                      type="text"
                      value={wijayaCodeMerchantInput}
                      onChange={(e) => setWijayaCodeMerchantInput(e.target.value)}
                      placeholder="WP..."
                      required
                      className="w-full px-3.5 py-2.5 text-xs font-mono bg-[#F4F6FB] border border-slate-200 rounded-lg text-[#050816] focus:border-[#2563EB] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div className="md:col-span-4">
                    <label className="block text-xs font-medium text-slate-600 mb-1.5">
                      WijayaPay API Key (api_key · Server-Only)
                    </label>
                    <input
                      type="password"
                      value={wijayaApiKeyInput}
                      onChange={(e) => setWijayaApiKeyInput(e.target.value)}
                      placeholder={
                        wijayaConfigured
                          ? '•••••••••••••••• (Aktif di Server, Tidak di Firestore)'
                          : 'Masukkan API Key WijayaPay'
                      }
                      required
                      className="w-full px-3.5 py-2.5 text-xs font-mono bg-[#F4F6FB] border border-slate-200 rounded-lg text-[#050816] focus:border-[#2563EB] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-xs font-medium text-slate-600 mb-1.5">
                      Nominal Pro (IDR)
                    </label>
                    <input
                      type="number"
                      min={1000}
                      step={500}
                      value={wijayaNominalInput}
                      onChange={(e) => setWijayaNominalInput(Number(e.target.value) || 10000)}
                      className="w-full px-3.5 py-2.5 text-xs font-mono bg-[#F4F6FB] border border-slate-200 rounded-lg text-[#050816] focus:border-[#2563EB] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div className="md:col-span-3">
                    <button
                      type="submit"
                      disabled={savingWijayaCreds}
                      className="w-full py-2.5 px-4 bg-[#091230] text-white text-xs font-semibold rounded-lg hover:bg-[#132252] disabled:opacity-50 transition-colors whitespace-nowrap"
                    >
                      {savingWijayaCreds ? 'Menyimpan...' : 'Aktifkan di Server'}
                    </button>
                  </div>
                </form>
              </section>

              {/* 2. Admin User Accounts & Pro Access Management Table — Crisp Pure White Card */}
              <section
                data-aos="fade-up"
                data-aos-delay="80"
                className="bg-white border border-slate-200 text-[#050816] rounded-2xl shadow-xl shadow-blue-950/30 overflow-hidden"
              >
                <div className="p-4 sm:p-5 border-b border-slate-200">
                  <h3 className="text-base font-bold text-[#050816]">
                    Manajemen Akun Pengguna &amp; Akses Pro
                  </h3>
                </div>
                {allUserPlans.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    Belum ada akun pengguna terdaftar.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-[#F4F6FB] text-slate-600 font-semibold">
                          <th className="py-3 px-4">Email User</th>
                          <th className="py-3 px-4">Status</th>
                          <th className="py-3 px-4">Paket</th>
                          <th className="py-3 px-4">Masa Aktif Pro</th>
                          <th className="py-3 px-4 text-right">Kontrol Admin</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {allUserPlans.map((uPlan) => (
                          <tr key={uPlan.id} className="hover:bg-slate-50">
                            <td className="py-3 px-4 font-mono font-semibold text-[#050816]">
                              {uPlan.email}
                            </td>
                            <td className="py-3 px-4 font-mono">
                              <span
                                className={
                                  uPlan.accountStatus === 'suspended'
                                    ? 'text-rose-600 font-bold'
                                    : 'text-emerald-700 font-semibold'
                                }
                              >
                                {uPlan.accountStatus || 'active'}
                              </span>
                            </td>
                            <td className="py-3 px-4 font-mono">
                              {uPlan.plan === 'unlimited' ? (
                                <span className="text-[#2563EB] font-bold">Pro Unlimited</span>
                              ) : (
                                <span className="text-slate-500">Gratis (1)</span>
                              )}
                            </td>
                            <td className="py-3 px-4 font-mono tabular-nums text-slate-600">
                              {uPlan.proExpiresAt === 'none' ? '-' : uPlan.proExpiresAt}
                            </td>
                            <td className="py-3 px-4 text-right">
                              <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                {uPlan.plan !== 'unlimited' ? (
                                  <button
                                    type="button"
                                    onClick={() => handleAdminManageUser(uPlan, 'grant_pro')}
                                    className="px-2.5 py-1.5 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 text-emerald-800 rounded-lg font-semibold whitespace-nowrap transition-colors"
                                  >
                                    Beri Pro
                                  </button>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleAdminManageUser(uPlan, 'extend_pro')}
                                      className="px-2.5 py-1.5 bg-[#DCE3FF] hover:bg-blue-200 text-[#1E3A8A] rounded-lg font-semibold whitespace-nowrap transition-colors"
                                    >
                                      +30 Hari
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleAdminManageUser(uPlan, 'revoke_pro')}
                                      className="px-2.5 py-1.5 bg-amber-50 border border-amber-200 hover:bg-amber-100 text-amber-800 rounded-lg font-semibold whitespace-nowrap transition-colors"
                                    >
                                      Hentikan Pro
                                    </button>
                                  </>
                                )}

                                {uPlan.accountStatus !== 'suspended' ? (
                                  <button
                                    type="button"
                                    onClick={() => handleAdminManageUser(uPlan, 'suspend_user')}
                                    className="px-2.5 py-1.5 bg-rose-50 border border-rose-200 hover:bg-rose-100 text-rose-700 rounded-lg font-semibold whitespace-nowrap transition-colors"
                                  >
                                    Suspend User
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => handleAdminManageUser(uPlan, 'activate_user')}
                                    className="px-2.5 py-1.5 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 text-emerald-800 rounded-lg font-semibold whitespace-nowrap transition-colors"
                                  >
                                    Aktifkan User
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {/* 3. Admin Domain Suspension Table — Crisp Pure White Card */}
              <section
                data-aos="fade-up"
                data-aos-delay="140"
                className="bg-white border border-slate-200 text-[#050816] rounded-2xl shadow-xl shadow-blue-950/30 overflow-hidden"
              >
                <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-[#050816]">
                      Moderasi &amp; Suspend Subdomain User
                    </h3>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Saat disuspend, record utama dan seluruh sub-record A/AAAA/CNAME otomatis diubah ke{' '}
                      <span className="font-mono font-semibold text-rose-700">proxied: true</span> agar halaman suspend tampil. Saat diaktifkan kembali, otomatis kembali ke{' '}
                      <span className="font-mono font-semibold text-[#2563EB]">proxied: false</span> (DNS Only).
                    </p>
                  </div>
                </div>
                {adminModerationFeedback && (
                  <div
                    className={`mx-4 sm:mx-5 mt-4 p-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-3 ${
                      adminModerationFeedback.type === 'success'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-rose-50 border-rose-200 text-rose-700'
                    }`}
                  >
                    <span>{adminModerationFeedback.text}</span>
                    <button
                      type="button"
                      onClick={() => setAdminModerationFeedback(null)}
                      className="text-[11px] font-semibold underline shrink-0"
                    >
                      Tutup
                    </button>
                  </div>
                )}
                {subdomains.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    Tidak ada subdomain untuk dimoderasi.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-[#F4F6FB] text-slate-600 font-semibold">
                          <th className="py-3 px-4">Subdomain</th>
                          <th className="py-3 px-4">Target DNS &amp; Mode Proxy</th>
                          <th className="py-3 px-4">Pemilik</th>
                          <th className="py-3 px-4">Status</th>
                          <th className="py-3 px-4 text-right">Kontrol Domain</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {subdomains.map((sub) => {
                          const isRowLoading = togglingSubId === sub.id;
                          const isSubProxied = Boolean(sub.proxied || sub.status === 'suspended');
                          return (
                            <tr key={sub.id} className="hover:bg-slate-50">
                              <td className="py-3 px-4 font-mono font-semibold text-[#050816]">
                                {sub.fullDomain}
                              </td>
                              <td className="py-3 px-4 font-mono text-slate-700">
                                <div>
                                  <strong className="text-[#2563EB]">{sub.recordType}</strong> →{' '}
                                  {sub.targetValue}
                                </div>
                                <div className="mt-0.5 text-[11px]">
                                  {isSubProxied ? (
                                    <span className="text-rose-600 font-semibold">
                                      proxied: true (Halaman Suspend Aktif)
                                    </span>
                                  ) : (
                                    <span className="text-slate-500">
                                      proxied: false (DNS Only · Web User)
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-3 px-4 font-mono text-slate-500">
                                {sub.ownerEmail}
                              </td>
                              <td className="py-3 px-4 font-mono">
                                <span
                                  className={
                                    sub.status === 'suspended'
                                      ? 'text-rose-600 font-bold'
                                      : sub.status === 'flagged'
                                      ? 'text-amber-700 font-semibold'
                                      : 'text-emerald-700 font-semibold'
                                  }
                                >
                                  {sub.status}
                                </span>
                              </td>
                              <td className="py-3 px-4 text-right">
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => navigateTo('visit', sub.subdomain)}
                                    className="px-2.5 py-1.5 bg-[#F4F6FB] border border-slate-200 hover:bg-slate-100 text-[#050816] font-semibold rounded-lg whitespace-nowrap transition-colors"
                                  >
                                    Lihat
                                  </button>
                                  {sub.status !== 'active' && (
                                    <button
                                      type="button"
                                      disabled={isRowLoading}
                                      onClick={() => handleToggleSubdomainStatus(sub, 'active')}
                                      className="px-2.5 py-1.5 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 disabled:opacity-50 text-emerald-800 font-semibold rounded-lg whitespace-nowrap transition-colors"
                                    >
                                      {isRowLoading ? 'Memproses...' : 'Aktifkan (proxied: false)'}
                                    </button>
                                  )}
                                  {sub.status !== 'suspended' && (
                                    <button
                                      type="button"
                                      disabled={isRowLoading}
                                      onClick={() => handleToggleSubdomainStatus(sub, 'suspended')}
                                      className="px-2.5 py-1.5 bg-rose-50 border border-rose-200 hover:bg-rose-100 disabled:opacity-50 text-rose-700 font-semibold rounded-lg whitespace-nowrap transition-colors"
                                    >
                                      {isRowLoading ? 'Memproses...' : 'Suspend (proxied: true)'}
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
      )}
    </>
  );

  return (
    <div className="min-h-screen bg-[#050816] text-[#F4F7FF] flex flex-col">
      {isConsoleRoute ? (
        /* CONSOLE WORKSPACE SHELL: Persistent Desktop Sidebar + Contextual Topbar + Main + Footer */
        <div className="flex flex-1 min-h-screen">
          <WorkspaceSidebar
            routePage={routePage}
            rootDomain={dnsStatus.rootDomain}
            userEmail={user?.email}
            userDisplayName={user?.displayName}
            isAdminUser={isAdminUser}
            currentPlan={currentPlan}
            proExpiresAt={userPlanDoc?.proExpiresAt}
            subdomainCount={userOwnedSubdomains.length}
            onNavigate={(page) => navigateTo(page)}
            onLoginGoogle={handleGoogleLogin}
            onLogout={logoutUser}
            onOpenUpgrade={() => setShowUpgradeModal(true)}
          />
          <div className="flex-1 min-w-0 flex flex-col">
            <WorkspaceTopbar
              routePage={routePage}
              rootDomain={dnsStatus.rootDomain}
              userEmail={user?.email}
              onNavigate={(page) => navigateTo(page)}
              onLoginGoogle={handleGoogleLogin}
              onOpenMobileMenu={() => setMobileMenuOpen(true)}
            />
            <main className="flex-1 flex flex-col">{renderMainContent()}</main>
            <Footer
              rootDomain={dnsStatus.rootDomain}
              isAdminUser={isAdminUser}
              onNavigate={(page) => navigateTo(page)}
              onOpenUpgrade={() => setShowUpgradeModal(true)}
            />
          </div>
        </div>
      ) : routePage === 'visit' ? (
        /* STANDALONE SUBDOMAIN PARKING VIEW */
        <main className="flex-1 flex flex-col">{renderMainContent()}</main>
      ) : (
        /* PUBLIC SHELL: 3-Zone Obsidian Topbar + Landing/Check + 4-Column Architectural Footer */
        <>
          <PublicTopbar
            routePage={routePage}
            userEmail={user?.email}
            isAdminUser={isAdminUser}
            onNavigate={(page) => navigateTo(page)}
            onLoginGoogle={handleGoogleLogin}
            onOpenMobileMenu={() => setMobileMenuOpen(true)}
          />
          <main className="flex-1 flex flex-col">{renderMainContent()}</main>
          <Footer
            rootDomain={dnsStatus.rootDomain}
            isAdminUser={isAdminUser}
            onNavigate={(page) => navigateTo(page)}
            onOpenUpgrade={() => setShowUpgradeModal(true)}
          />
        </>
      )}

      {/* Global Slide-Out Mobile Sidemenu Drawer */}
      <MobileDrawer
        open={mobileMenuOpen}
        onClose={() => setMobileMenuOpen(false)}
        routePage={routePage}
        rootDomain={dnsStatus.rootDomain}
        userEmail={user?.email}
        userDisplayName={user?.displayName}
        isAdminUser={isAdminUser}
        currentPlan={currentPlan}
        proExpiresAt={userPlanDoc?.proExpiresAt}
        subdomainCount={userOwnedSubdomains.length}
        onNavigate={(page) => navigateTo(page)}
        onLoginGoogle={handleGoogleLogin}
        onLogout={logoutUser}
        onOpenUpgrade={() => setShowUpgradeModal(true)}
      />

      {selectedSubdomainForDns && user && (
        <DnsRecordsModal
          subdomain={selectedSubdomainForDns}
          currentUserId={user.uid}
          personalApiToken={personalApiToken}
          onClose={() => setSelectedSubdomainForDns(null)}
          onUpdatePrimaryRecord={handleUpdatePrimaryRecord}
        />
      )}

      {showUpgradeModal && (
        <UpgradePlanModal
          currentPlan={currentPlan}
          user={user}
          userEmail={user?.email || ''}
          onClose={() => setShowUpgradeModal(false)}
          onConfirmUpgrade={handleConfirmUpgrade}
        />
      )}

      {selectedInvoiceTx && (
        <PaymentInvoiceModal
          transaction={selectedInvoiceTx}
          rootDomain={dnsStatus.rootDomain}
          onClose={() => setSelectedInvoiceTx(null)}
        />
      )}
    </div>
  );
}

export default function App() {
  const hostname = window.location.hostname.toLowerCase();
  const rootDomain = 'shrt.ai.id';

  const isSubdomainHost =
    hostname !== rootDomain &&
    hostname !== `www.${rootDomain}` &&
    hostname.endsWith(`.${rootDomain}`);

  if (isSubdomainHost) {
    return (
      <ErrorBoundary>
        <SubdomainVisitPage
          domainQuery={hostname}
          rootDomain={rootDomain}
          onBackHome={() => {
            window.location.href = `https://${rootDomain}`;
          }}
          onRegisterNow={(prefix) => {
            window.location.href = `https://${rootDomain}/?claim=${encodeURIComponent(prefix)}`;
          }}
          onConnectNow={() => {
            window.location.href = `https://${rootDomain}`;
          }}
        />
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <MainApp />
    </ErrorBoundary>
  );
}
