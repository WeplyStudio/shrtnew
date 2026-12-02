/**
 * Strict Anti-Abuse, Brand Protection & Illegal Subdomain Name Policy for shrtdomain.
 * Blocks:
 *  - Platform pembayaran & e-wallet
 *  - Pinjol & paylater
 *  - Bank nasional & internasional
 *  - Nama perusahaan besar (tech, telco, BUMN, cloud, crypto)
 *  - Aplikasi toko online / e-commerce
 *  - Brand shrt / shrtdomain
 *  - Judol / perjudian online
 *  - Istilah ilegal, phishing, malware, dan subdomain sistem internal
 */

export interface DomainPolicyResult {
  allowed: boolean;
  category?:
    | 'payment'
    | 'pinjol'
    | 'bank'
    | 'company'
    | 'ecommerce'
    | 'brand'
    | 'judol'
    | 'illegal'
    | 'reserved'
    | 'format';
  matchedKeyword?: string;
  reason: string;
}

const BANNED_BRAND_SHRT: string[] = [
  'shrt',
  'shrtdomain',
  'shrtai',
  'shrtdns',
  'shrtid',
  'shrtlink',
  'shrturl',
  'shortdomain',
];

const BANNED_PAYMENT_PLATFORMS: string[] = [
  'gopay', 'ovo', 'dana', 'shopeepay', 'linkaja', 'qris', 'paypal', 'stripe',
  'midtrans', 'xendit', 'doku', 'faspay', 'oyindonesia', 'oy', 'flip', 'sakuku',
  'isaku', 'kaspro', 'paytren', 'payoneer', 'wise', 'transferwise', 'revolut',
  'skrill', 'neteller', 'alipay', 'wechatpay', 'applepay', 'googlepay', 'gpay',
  'samsungpay', 'venmo', 'cashapp', 'zelle', 'klarna', 'affirm', 'afterpay',
  'adyen', 'razorpay', 'square', 'braintree', 'ipaymu', 'duitku', 'tripay',
  'nicepay', 'durianpay', 'espay', 'finpay', 'prismalink', 'mastercard', 'visa',
  'amex', 'americanexpress', 'gpn', 'bifast', 'westernunion', 'moneygram',
  'remitly', 'worldremit', 'payfazz', 'fazz', 'moka', 'mokapos', 'qonto',
  'chime', 'monzo', 'n26', 'astrapay', 'motionpay', 'virgo', 'blu', 'jenius',
];

const BANNED_PINJOL: string[] = [
  'pinjol', 'pinjamanonline', 'kredivo', 'akulaku', 'indodana', 'adapundi',
  'adakami', 'easycash', 'rupiahcepat', 'kreditpintar', 'tunaiku', 'julo',
  'uangme', 'danafloat', 'danabijak', 'danafix', 'danarupiah', 'pinjamwinwin',
  'pinjamyuk', 'pinjamduit', 'pinjamgo', 'pinjammodal', 'kredito', 'kredinesia',
  'kreditcepat', 'kreditpro', 'maucash', 'finmas', 'finplus', 'bantusaku',
  'uku', 'singa', 'samir', 'modalnasional', 'modalku', 'koinworks', 'investree',
  'amartha', 'akseleran', 'danamas', 'mekar', 'cashwagon', 'cashcepat',
  'tunaikita', 'tunai', 'paylater', 'spaylater', 'gopaylater', 'ovopaylater',
  'travelokapaylater', 'homecredit', 'baf', 'adira', 'womfinance', 'fifgroup',
  'mcf', 'kredifazz', 'cairin', 'solusiku', 'danakini', 'klikacc', 'kreditplus',
  'bfi', 'accfinance', 'mandiritunas', 'clipan', 'pinjamgampang', 'uangteman',
];

const BANNED_BANKS: string[] = [
  'bca', 'klikbca', 'mybca', 'bcadigital', 'mandiri', 'livin', 'kopra', 'bri',
  'brimo', 'brilink', 'bni', 'wondr', 'bsi', 'byond', 'cimb', 'octo', 'octomobile',
  'danamon', 'permata', 'permatanet', 'btn', 'panin', 'ocbc', 'uob', 'maybank',
  'mega', 'bankmega', 'bukopin', 'kbstar', 'kbbukopin', 'btpn', 'jago', 'bankjago',
  'seabank', 'neobank', 'bankneo', 'allobank', 'superbank', 'linebank', 'krom',
  'amarbank', 'nobu', 'sinarmas', 'bjb', 'bankdki', 'bankjatim', 'bankjateng',
  'bankbanten', 'bankkalbar', 'bankkaltim', 'banksumut', 'banknagari', 'muamalat',
  'hsbc', 'citibank', 'citi', 'chase', 'jpmorgan', 'wellsfargo', 'bankofamerica',
  'bofa', 'barclays', 'santander', 'ubs', 'deutschebank', 'ing', 'rabobank',
  'dbs', 'posb', 'standardchartered', 'scb', 'goldmansachs', 'morganstanley',
  'bankindonesia', 'bi', 'ojk', 'lps', 'ibanking', 'mbanking', 'ebanking',
];

const BANNED_MAJOR_COMPANIES: string[] = [
  'google', 'gmail', 'youtube', 'android', 'chrome', 'alphabet', 'meta',
  'facebook', 'instagram', 'whatsapp', 'threads', 'messenger', 'apple', 'icloud',
  'iphone', 'ipad', 'macbook', 'microsoft', 'windows', 'office365', 'outlook',
  'azure', 'xbox', 'linkedin', 'github', 'openai', 'chatgpt', 'anthropic',
  'claude', 'deepmind', 'gemini', 'nvidia', 'intel', 'amd', 'qualcomm', 'ibm',
  'oracle', 'cisco', 'adobe', 'salesforce', 'sap', 'shopify', 'stripe', 'aws',
  'amazon', 'netflix', 'spotify', 'disney', 'tiktok', 'bytedance', 'telegram',
  'discord', 'slack', 'zoom', 'notion', 'figma', 'canva', 'dropbox', 'twitter',
  'xcorp', 'reddit', 'pinterest', 'snapchat', 'twitch', 'steam', 'valve',
  'roblox', 'epicgames', 'sony', 'samsung', 'xiaomi', 'oppo', 'vivo', 'huawei',
  'lenovo', 'asus', 'acer', 'tesla', 'spacex', 'uber', 'airbnb', 'grab', 'gojek',
  'goto', 'traveloka', 'tiketcom', 'agoda', 'bookingcom', 'expedia', 'garuda',
  'lionair', 'airasia', 'kai', 'telkom', 'telkomsel', 'indihome', 'indosat',
  'im3', 'tri', 'xl', 'xlaxiata', 'smartfren', 'biznet', 'myrepublic', 'pln',
  'pertamina', 'mypertamina', 'bpjs', 'pajak', 'djp', 'kemkominfo', 'komdigi',
  'polri', 'kemenkeu', 'jne', 'jnt', 'sicepat', 'anteraja', 'posindonesia',
  'tiki', 'ninjaexpress', 'dhl', 'fedex', 'ups', 'cloudflare', 'vercel',
  'netlify', 'firebase', 'supabase', 'digitalocean', 'heroku', 'railway',
  'binance', 'coinbase', 'kraken', 'okx', 'bybit', 'indodax', 'tokocrypto',
  'pintu', 'pluang', 'bibit', 'ajaib', 'stockbit', 'metamask', 'trustwallet',
  'astra', 'djarum', 'unilever', 'indofood', 'mayora', 'kalbe', 'wings',
  'sinarmas', 'lippo', 'ciputra', 'agungsedayu', 'transcorp', 'mnc', 'kompas',
  'detik', 'cnnindonesia', 'cnbcindonesia',
];

const BANNED_ECOMMERCE: string[] = [
  'shopee', 'tokopedia', 'lazada', 'bukalapak', 'blibli', 'zalora', 'olx',
  'jdid', 'bhinneka', 'sociolla', 'orami', 'ralali', 'monotaro', 'ruparupa',
  'dekoruma', 'jakmall', 'jakartanotebook', 'elevenia', 'matahari', 'mapclub',
  'indomaret', 'klikindomaret', 'alfamart', 'alfagift', 'alfamidi', 'superindo',
  'hypermart', 'transmart', 'lottemart', 'sayurbox', 'astro', 'segari',
  'halodoc', 'alodokter', 'k24klik', 'ebay', 'alibaba', 'aliexpress', 'taobao',
  'tmall', '1688', 'temu', 'shein', 'etsy', 'walmart', 'target', 'bestbuy',
  'costco', 'ikea', 'uniqlo', 'zara', 'hnm', 'nike', 'adidas', 'sephora',
  'carousell', 'mercari', 'rakuten', 'flipkart', 'myntra', 'noon', 'jumia',
  'tokoonline', 'olshop', 'marketplace', 'flashsale',
];

const BANNED_JUDOL: string[] = [
  'judol', 'judi', 'slot', 'gacor', 'maxwin', 'pragmatic', 'pgsoft', 'habanero',
  'joker123', 'sbobet', 'togel', 'toto', '4d', 'hk4d', 'sgp4d', 'sdy4d', 'macau',
  'casino', 'kasino', 'poker', 'domino', 'qq', 'pkv', 'gaple', 'ceme', 'capsa',
  'roulette', 'baccarat', 'blackjack', 'sicbo', 'taruhan', 'bet', 'betting', '1xbet',
  'bet365', 'parlay', 'mixparlay', 'bola88', 'slot88', 'slot77', 'slot99', 'dewa88',
  'zeus88', 'olympus', 'gatesofolympus', 'starlightprincess', 'mahjongways', 'scatter',
  'jackpot', 'jp', 'rtp', 'rtpslot', 'bocorangacor', 'linkalternatif', 'bandar', 'agenjudi',
];

const BANNED_ILLEGAL_GLOBAL: string[] = [
  'phish', 'phishing', 'malware', 'ransomware', 'trojan', 'spyware', 'keylogger',
  'botnet', 'ddos', 'exploit', '0day', 'darkweb', 'silkroad', 'carding', 'ccdump',
  'cvv', 'fullz', 'fraud', 'scam', 'ponzi', 'hyip', 'moneygame', 'pencucianuang',
  'laundering', 'narkoba', 'drugs', 'cocaine', 'heroin', 'meth', 'fentanyl', 'ganja',
  'weed', 'cannabis', 'hitman', 'weapons', 'firearms', 'isis', 'terror', 'teroris',
  'childporn', 'csam', 'bokep', 'porn', 'xxx', 'xvideos', 'pornhub', 'xnxx', 'onlyfans',
  'hack', 'hacker', 'cracker', 'keygen', 'nulled', 'warez', 'piratebay', 'torrent',
  'verify-login', 'secure-login', 'account-verify', 'wallet-connect', 'seedphrase',
];

const RESERVED_SYSTEM: string[] = [
  'admin', 'administrator', 'root', 'sysadmin', 'support', 'help', 'security',
  'abuse', 'postmaster', 'hostmaster', 'webmaster', 'ns1', 'ns2', 'ns3', 'ns4',
  'dns', 'mail', 'smtp', 'pop', 'imap', 'ftp', 'sftp', 'ssh', 'vpn', 'api',
  'cdn', 'www', 'parking', 'status', 'billing', 'payment', 'checkout', 'auth',
  'login', 'oauth', 'sso', 'dashboard', 'console', 'squarespace',
];

/**
 * Matches forbidden keywords accurately:
 * - Short keywords (<= 3 chars, e.g., "bca", "bri", "bni", "bi", "xl", "oy", "jp", "qq", "aws")
 *   match exact domain OR hyphen-delimited tokens (e.g., "bca", "klik-bca", "bri-login")
 *   so legitimate names like "orbitly", "studio", "karya", "velora", "lumora" are NOT falsely blocked.
 * - Longer keywords (>= 4 chars, e.g., "shrt", "shopee", "kredivo", "gopay", "mandiri", "google")
 *   match exact, substring, and leetspeak-normalized forms.
 */
function matchesKeyword(clean: string, normalized: string, tokens: string[], keyword: string): boolean {
  const w = keyword.toLowerCase();
  if (clean === w || normalized === w) return true;
  if (tokens.includes(w)) return true;

  if (w.length >= 4) {
    return clean.includes(w) || normalized.includes(w);
  }

  // Also check if a 3-letter token appears with digits attached inside a token (e.g. "bca88", "bri123", "slot88")
  if (w.length === 3) {
    return tokens.some((tok) => tok === w || new RegExp(`^${w}\\d+$`).test(tok) || new RegExp(`^\\d+${w}$`).test(tok));
  }

  return false;
}

export function validateSubdomainName(rawName: string): DomainPolicyResult {
  const clean = rawName.trim().toLowerCase();

  if (clean.length < 3 || clean.length > 63) {
    return {
      allowed: false,
      category: 'format',
      reason: 'Nama subdomain harus terdiri dari 3 hingga 63 karakter.',
    };
  }

  if (!/^[a-z0-9-]+$/.test(clean) || clean.startsWith('-') || clean.endsWith('-') || clean.includes('--')) {
    return {
      allowed: false,
      category: 'format',
      reason: 'Hanya huruf kecil (a-z), angka (0-9), dan tanda hubung tunggal (-) yang diperbolehkan.',
    };
  }

  const tokens = clean.split('-').filter(Boolean);

  // Normalized version without hyphens or leet digits for strict substring detection
  const normalized = clean
    .replace(/-/g, '')
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/7/g, 't')
    .replace(/8/g, 'b');

  // 1. Brand shrt / shrtdomain (strict substring)
  for (const word of BANNED_BRAND_SHRT) {
    if (matchesKeyword(clean, normalized, tokens, word)) {
      return {
        allowed: false,
        category: 'brand',
        matchedKeyword: word,
        reason: `DILARANG: Subdomain tidak boleh menggunakan atau mengandung merek resmi shrt / shrtdomain ("${word}").`,
      };
    }
  }

  // 2. Reserved system names
  if (RESERVED_SYSTEM.includes(clean)) {
    return {
      allowed: false,
      category: 'reserved',
      matchedKeyword: clean,
      reason: `Nama "${clean}" adalah subdomain sistem internal yang dicadangkan.`,
    };
  }

  // 3. Payment platforms & e-wallets
  for (const word of BANNED_PAYMENT_PLATFORMS) {
    if (matchesKeyword(clean, normalized, tokens, word)) {
      return {
        allowed: false,
        category: 'payment',
        matchedKeyword: word,
        reason: `DILARANG: Subdomain mengandung nama platform pembayaran / dompet digital ("${word}").`,
      };
    }
  }

  // 4. Pinjol & paylater
  for (const word of BANNED_PINJOL) {
    if (matchesKeyword(clean, normalized, tokens, word)) {
      return {
        allowed: false,
        category: 'pinjol',
        matchedKeyword: word,
        reason: `DILARANG: Subdomain mengandung nama aplikasi pinjol / paylater ("${word}").`,
      };
    }
  }

  // 5. Banks
  for (const word of BANNED_BANKS) {
    if (matchesKeyword(clean, normalized, tokens, word)) {
      return {
        allowed: false,
        category: 'bank',
        matchedKeyword: word,
        reason: `DILARANG: Subdomain mengandung nama institusi perbankan ("${word}").`,
      };
    }
  }

  // 6. E-commerce / Online store apps
  for (const word of BANNED_ECOMMERCE) {
    if (matchesKeyword(clean, normalized, tokens, word)) {
      return {
        allowed: false,
        category: 'ecommerce',
        matchedKeyword: word,
        reason: `DILARANG: Subdomain mengandung nama aplikasi toko online / e-commerce ("${word}").`,
      };
    }
  }

  // 7. Major companies
  for (const word of BANNED_MAJOR_COMPANIES) {
    if (matchesKeyword(clean, normalized, tokens, word)) {
      return {
        allowed: false,
        category: 'company',
        matchedKeyword: word,
        reason: `DILARANG: Subdomain mengandung nama perusahaan besar atau merek terproteksi ("${word}").`,
      };
    }
  }

  // 8. Judol / online gambling
  for (const word of BANNED_JUDOL) {
    if (matchesKeyword(clean, normalized, tokens, word)) {
      return {
        allowed: false,
        category: 'judol',
        matchedKeyword: word,
        reason: `DILARANG KERAS: Subdomain terindikasi mengandung istilah perjudian online / slot ("${word}").`,
      };
    }
  }

  // 9. Illegal / phishing / malware
  for (const word of BANNED_ILLEGAL_GLOBAL) {
    if (matchesKeyword(clean, normalized, tokens, word)) {
      return {
        allowed: false,
        category: 'illegal',
        matchedKeyword: word,
        reason: `DILARANG KERAS: Subdomain mengandung istilah ilegal, phishing, atau malware ("${word}").`,
      };
    }
  }

  return {
    allowed: true,
    reason: 'Nama subdomain bersih dan mematuhi kebijakan keamanan global shrtdomain.',
  };
}
