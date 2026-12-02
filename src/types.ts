import { Timestamp } from 'firebase/firestore';

export type DnsRecordType = 'A' | 'AAAA' | 'CNAME' | 'TXT' | 'MX';
export type PrimaryRecordType = 'A' | 'AAAA' | 'CNAME' | 'TXT';
export type SubdomainStatus = 'active' | 'flagged' | 'suspended';
export type SecurityVerdict = 'safe' | 'suspicious' | 'malicious';
export type AccountStatus = 'active' | 'suspended';

export interface SubdomainDoc {
  id: string;
  ownerId: string;
  ownerEmail: string;
  subdomain: string;
  rootDomain: string;
  fullDomain: string;
  recordType: PrimaryRecordType;
  targetValue: string;
  ttl: number;
  proxied: boolean;
  status: SubdomainStatus;
  securityScore: number;
  securityVerdict: SecurityVerdict;
  securityReason: string;
  requests24h: number;
  bandwidthMb24h: number;
  blockedThreats24h: number;
  latencyMs: number;
  cfRecordId: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface DnsRecordDoc {
  id: string;
  subdomainId: string;
  ownerId: string;
  host: string;
  type: DnsRecordType;
  content: string;
  ttl: number;
  proxied: boolean;
  cfRecordId: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface SecurityScanDoc {
  id: string;
  ownerId: string;
  targetUrl: string;
  domain: string;
  verdict: SecurityVerdict;
  riskScore: number;
  threatTypes: string;
  summary: string;
  sslValid: boolean;
  createdAt?: Timestamp | null;
}

export interface UserPlanDoc {
  id: string;
  ownerId: string;
  email: string;
  plan: 'free' | 'unlimited';
  accountStatus: AccountStatus;
  proExpiresAt: string;
  priceIdr: number;
  paymentMethod: string;
  invoiceRef: string;
  updatedAt?: Timestamp | null;
}

export interface CloudflareStatus {
  mode: string;
  connected: boolean;
  liveConfigured?: boolean;
  hasCredentials?: boolean;
  upstreamError?: string;
  rootDomain: string;
  zoneName: string;
  nameservers: string[];
  message: string;
}

export interface WijayaPayQrisResponseData {
  payment_name: string;
  payment_method: 'QRIS';
  nominal?: number;
  total_bayar: number;
  total_fee: number;
  total_diterima: number;
  ref_id: string;
  trx_reference: string;
  expired: string;
  callback_url: string;
  qr_image: string;
  qr_string: string;
}

export interface PaymentTransactionDoc {
  id: string;
  ownerId: string;
  email: string;
  refId: string;
  trxReference: string;
  paymentMethod: 'QRIS';
  nominal: number;
  totalBayar: number;
  totalFee: number;
  qrString: string;
  expired: string;
  statusPembayaran: 'pending' | 'paid' | 'expired' | 'failed';
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

