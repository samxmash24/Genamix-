import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PLAN_CONFIGS,
  checkQuota,
  consumeQuotaAtomic,
  createEmptyUsage,
  getPlanPrice,
  getRecommendedUpgrade,
} from './plans';
import {
  analyzeSimilarNames,
  classifyRiskFromCoverage,
  findSharedAffix,
  levenshteinDistance,
  normalizeBrandName,
  phoneticSkeleton,
  soundex,
} from './similarity';
import {
  IdempotencyStore,
  applySubscriptionTransition,
  buildCancelTokenXml,
  buildChargeTokenRecurrentXml,
  buildCreateTokenXml,
  buildHostedCheckoutUrl,
  buildRefundTokenXml,
  buildVerifyTokenXml,
  escapeXml,
  isDpoPaymentApproved,
  isDpoPaymentPending,
  isValidDpoToken,
  isValidSafeHttpsUrl,
  parseDpoResponse,
  verifyCallbackSecret,
} from './payments';
import {
  buildTavilySearchPayload,
  classifyTavilyFailure,
  extractTavilyErrorText,
  mapTavilyResultsToWebIntel,
  sanitizeWebResultUrl,
} from './tavily';
import {
  extractFirebaseAuthCode,
  formatFirebaseAuthError,
  resolveFirebaseConfig,
} from './firebaseAuthHelpers';

// ---- Similarity Engine Tests ----
test('normalizeBrandName strips spaces, case, and punctuation', () => {
  assert.equal(normalizeBrandName('  Gen-A Mix! '), 'genamix');
});

test('levenshteinDistance calculates exact edit distances', () => {
  assert.equal(levenshteinDistance('stripe', 'stripe'), 0);
  assert.equal(levenshteinDistance('stripe', 'strype'), 1);
  assert.equal(levenshteinDistance('kora', 'cora'), 1);
  assert.equal(levenshteinDistance('', 'abc'), 3);
});

test('soundex and phoneticSkeleton match phonetic equivalents', () => {
  assert.equal(soundex('Robert'), soundex('Rupert'));
  assert.equal(phoneticSkeleton('Pharos'), phoneticSkeleton('Faros'));
  assert.equal(phoneticSkeleton('Kinetix'), phoneticSkeleton('Kinetics'));
});

test('findSharedAffix identifies shared prefix and suffix collisions', () => {
  assert.equal(findSharedAffix('genamix', 'genaflow'), 'prefix "gena"');
  assert.equal(findSharedAffix('paystack', 'devstack'), 'suffix "stack"');
  assert.equal(findSharedAffix('abc', 'abd'), undefined);
});

test('analyzeSimilarNames weights phonetic + industry overlap higher', () => {
  const matches = analyzeSimilarNames(
    'Strype',
    [
      { name: 'Stripe', source: 'Index', industry: 'Fintech' },
      { name: 'Banana', source: 'Index', industry: 'Food' },
    ],
    'Fintech'
  );
  assert.equal(matches.length, 1);
  assert.equal(matches[0].name, 'Stripe');
  assert.equal(matches[0].riskLevel, 'high');
});

test('classifyRiskFromCoverage enforces Insufficient data below 15%', () => {
  const result = classifyRiskFromCoverage({
    domainStatuses: ['unverified', 'unverified', 'unverified', 'unverified'],
    socialStatuses: ['unverified', 'unverified', 'unverified'],
    trademarkStatuses: ['unverified', 'unverified', 'unverified'],
    similarMatches: [],
    checksCompleted: 1,
    checksTotal: 19,
  });
  assert.equal(result.riskCategory, 'Insufficient data');
  assert.equal(result.coveragePercentage < 15, true);
});

test('classifyRiskFromCoverage computes Low/Moderate/High risk when coverage >= 15%', () => {
  const low = classifyRiskFromCoverage({
    domainStatuses: ['available', 'available', 'available'],
    socialStatuses: ['available'],
    trademarkStatuses: ['unverified'],
    similarMatches: [],
    checksCompleted: 4,
    checksTotal: 10,
  });
  assert.equal(low.riskCategory, 'Low risk');

  const high = classifyRiskFromCoverage({
    domainStatuses: ['occupied', 'occupied', 'occupied'],
    socialStatuses: ['occupied', 'occupied'],
    trademarkStatuses: ['potential_conflict'],
    similarMatches: [],
    checksCompleted: 6,
    checksTotal: 10,
  });
  assert.equal(high.riskCategory, 'High risk');
});

// ---- Monetization & Quota Engine Tests ----
test('annual billing applies configured discount accurately', () => {
  const pro = DEFAULT_PLAN_CONFIGS.pro;
  const monthly = getPlanPrice(pro, 'monthly');
  const annual = getPlanPrice(pro, 'annual');
  assert.equal(monthly.amountUsd, 12);
  assert.equal(annual.savingsPercent, 20);
  assert.equal(annual.amountUsd, 115.2);
  assert.equal(annual.monthlyEquivalentUsd, 9.6);
});

test('free plan quota blocks requests beyond limit and recommends Starter', () => {
  const free = DEFAULT_PLAN_CONFIGS.free;
  const usage = {
    ...createEmptyUsage(new Date('2026-12-01T00:00:00Z')),
    researchChecksUsed: free.entitlements.researchChecksPerMonth,
  };
  const check = checkQuota(free, usage, 'researchChecks', 1);
  assert.equal(check.allowed, false);
  assert.equal(check.recommendedPlan, 'starter');
  assert.equal(getRecommendedUpgrade('starter'), 'pro');
  assert.equal(getRecommendedUpgrade('pro'), 'business');
  assert.equal(getRecommendedUpgrade('business'), undefined);
});

test('consumeQuotaAtomic rolls over period cleanly and prevents concurrent bypass', () => {
  const free = DEFAULT_PLAN_CONFIGS.free;
  const usage = {
    ...createEmptyUsage(new Date('2026-11-15T00:00:00Z')),
    exportsUsed: 2,
  };
  const firstDec = consumeQuotaAtomic(usage, free, 'exports', 1, new Date('2026-12-02T00:00:00Z'));
  assert.equal(firstDec.ok, true);
  assert.equal(firstDec.usage.exportsUsed, 1);

  const secondDec = consumeQuotaAtomic(firstDec.usage, free, 'exports', 1, new Date('2026-12-02T00:00:00Z'));
  assert.equal(secondDec.ok, true);
  assert.equal(secondDec.usage.exportsUsed, 2);

  const thirdDec = consumeQuotaAtomic(secondDec.usage, free, 'exports', 1, new Date('2026-12-02T00:00:00Z'));
  assert.equal(thirdDec.ok, false);
  assert.equal(thirdDec.usage.exportsUsed, 2);
});

// ---- DPO Pay by Network API v6 Security & Protocol Tests ----
test('escapeXml neutralizes XML injection characters', () => {
  assert.equal(
    escapeXml('<script attr="x">&\'test\'</script>'),
    '&lt;script attr=&quot;x&quot;&gt;&amp;&apos;test&apos;&lt;/script&gt;'
  );
});

test('buildCreateTokenXml generates valid XML for card recurring and Mobile Money channels', () => {
  const cardXml = buildCreateTokenXml({
    companyToken: 'TEST-TOKEN-1234',
    serviceType: '5525',
    amount: 115.2,
    currency: 'usd',
    companyRef: 'gnx_pro_annual_01',
    redirectUrl: 'https://genamix.app/api/billing/dpo/callback',
    backUrl: 'https://genamix.app/api/billing/dpo/back',
    serviceDescription: 'Genamix Pro & Brand <Studio>',
    customerEmail: 'founder@genamix.app',
    paymentChannel: 'card',
    allowRecurrent: true,
    ptlMinutes: 30,
  });
  assert.match(cardXml, /<Request>createToken<\/Request>/);
  assert.match(cardXml, /<PaymentAmount>115\.20<\/PaymentAmount>/);
  assert.match(cardXml, /<PaymentCurrency>USD<\/PaymentCurrency>/);
  assert.match(cardXml, /<CompanyRefUnique>1<\/CompanyRefUnique>/);
  assert.match(cardXml, /<DefaultPayment>CC<\/DefaultPayment>/);
  assert.match(cardXml, /<AllowRecurrent>1<\/AllowRecurrent>/);
  assert.match(cardXml, /Genamix Pro &amp; Brand &lt;Studio&gt;/);

  const mtnXml = buildCreateTokenXml({
    companyToken: 'TEST-TOKEN-1234',
    serviceType: '5525',
    amount: 12,
    currency: 'USD',
    companyRef: 'gnx_pro_mtn_01',
    redirectUrl: 'https://genamix.app/api/billing/dpo/callback',
    backUrl: 'https://genamix.app/api/billing/dpo/back',
    serviceDescription: 'Genamix Pro Monthly',
    customerEmail: 'founder@genamix.app',
    customerPhone: '+250780000000',
    paymentChannel: 'mtn_momo',
  });
  assert.match(mtnXml, /<DefaultPayment>MO<\/DefaultPayment>/);
  assert.match(mtnXml, /<DefaultPaymentCountry>Rwanda<\/DefaultPaymentCountry>/);
  assert.match(mtnXml, /<DefaultPaymentMNO>MTN<\/DefaultPaymentMNO>/);
  assert.doesNotMatch(mtnXml, /<AllowRecurrent>1<\/AllowRecurrent>/);

  const airtelXml = buildCreateTokenXml({
    companyToken: 'TEST-TOKEN-1234',
    serviceType: '5525',
    amount: 12,
    currency: 'USD',
    companyRef: 'gnx_pro_airtel_01',
    redirectUrl: 'https://genamix.app/api/billing/dpo/callback',
    backUrl: 'https://genamix.app/api/billing/dpo/back',
    serviceDescription: 'Genamix Pro Monthly',
    customerEmail: 'founder@genamix.app',
    paymentChannel: 'airtel_money',
  });
  assert.match(airtelXml, /<DefaultPaymentMNO>Airtel<\/DefaultPaymentMNO>/);
});

test('DPO verifyToken, cancelToken, refundToken, and chargeTokenRecurrent builders emit strict XML', () => {
  const verify = buildVerifyTokenXml({
    companyToken: 'COMP-1234',
    transToken: '9F4D-8B2C-1122',
    companyRef: 'gnx_ref_1',
  });
  assert.match(verify, /<Request>verifyToken<\/Request>/);
  assert.match(verify, /<TransactionToken>9F4D-8B2C-1122<\/TransactionToken>/);

  const cancel = buildCancelTokenXml({ companyToken: 'COMP-1234', transToken: '9F4D-8B2C-1122' });
  assert.match(cancel, /<Request>cancelToken<\/Request>/);

  const refund = buildRefundTokenXml({
    companyToken: 'COMP-1234',
    transToken: '9F4D-8B2C-1122',
    refundAmount: 19.5,
    refundDetails: 'Customer duplicate order',
  });
  assert.match(refund, /<Request>refundToken<\/Request>/);
  assert.match(refund, /<refundAmount>19\.50<\/refundAmount>/);

  const recurrent = buildChargeTokenRecurrentXml({
    companyToken: 'COMP-1234',
    transToken: '9F4D-8B2C-1122',
    subscriptionToken: 'SUB-TOKEN-XYZ',
  });
  assert.match(recurrent, /<Request>chargeTokenRecurrent<\/Request>/);
  assert.match(recurrent, /<subscriptionToken>SUB-TOKEN-XYZ<\/subscriptionToken>/);
});

test('parseDpoResponse handles CDATA, entities, approved vs pending vs declined codes', () => {
  const paidXml = `<?xml version="1.0" encoding="utf-8"?>
<API3G>
  <Result>000</Result>
  <ResultExplanation><![CDATA[Transaction Paid & Verified]]></ResultExplanation>
  <TransToken>ABCDEF12-3456-7890</TransToken>
  <TransactionAmount>115.20</TransactionAmount>
  <TransactionCurrency>USD</TransactionCurrency>
  <TransactionStatus>C</TransactionStatus>
  <SubscriptionToken>SUB-998877</SubscriptionToken>
</API3G>`;
  const parsed = parseDpoResponse(paidXml);
  assert.equal(parsed.result, '000');
  assert.equal(parsed.resultExplanation, 'Transaction Paid & Verified');
  assert.equal(parsed.transactionAmount, 115.2);
  assert.equal(parsed.subscriptionToken, 'SUB-998877');
  assert.equal(isDpoPaymentApproved(parsed), true);
  assert.equal(isDpoPaymentPending(parsed), false);

  const pending = parseDpoResponse('<API3G><Result>900</Result><ResultExplanation>Transaction not paid yet</ResultExplanation></API3G>');
  assert.equal(isDpoPaymentApproved(pending), false);
  assert.equal(isDpoPaymentPending(pending), true);

  const invalid = parseDpoResponse('<API3G><Result>801</Result><ResultExplanation>Request missing company token</ResultExplanation></API3G>');
  assert.equal(isDpoPaymentApproved(invalid), false);
  assert.equal(isDpoPaymentPending(invalid), false);
});

test('buildHostedCheckoutUrl validates token format and enforces public HTTPS', () => {
  assert.equal(isValidDpoToken('ABCD-1234-EF56'), true);
  assert.equal(isValidDpoToken('bad token!'), false);
  const url = buildHostedCheckoutUrl('ABCD-1234-EF56');
  assert.equal(url, 'https://secure.3gdirectpay.com/payv3.php?ID=ABCD-1234-EF56');
  assert.throws(() => buildHostedCheckoutUrl('short'));
  assert.throws(() => buildHostedCheckoutUrl('ABCD-1234-EF56', 'http://insecure.example.com/pay'));
});

test('verifyCallbackSecret enforces timing-safe comparison when configured', () => {
  assert.equal(verifyCallbackSecret('my-secret-key', 'my-secret-key'), true);
  assert.equal(verifyCallbackSecret('wrong-secret', 'my-secret-key'), false);
  assert.equal(verifyCallbackSecret(undefined, 'my-secret-key'), false);
  assert.equal(verifyCallbackSecret(undefined, undefined), true);
});

test('IdempotencyStore rejects duplicate DPO settlement keys', () => {
  const store = new IdempotencyStore(10);
  assert.equal(store.mark('dpo:settle:ABCD-1234-EF56'), true);
  assert.equal(store.has('dpo:settle:ABCD-1234-EF56'), true);
  assert.equal(store.mark('dpo:settle:ABCD-1234-EF56'), false);
});

test('subscription state machine handles failed, renewal_required, and refunded transitions', () => {
  assert.equal(applySubscriptionTransition('expired', 'payment.succeeded'), 'active');
  assert.equal(applySubscriptionTransition('active', 'payment.failed'), 'grace_period');
  assert.equal(applySubscriptionTransition('grace_period', 'payment.failed'), 'past_due');
  assert.equal(applySubscriptionTransition('active', 'renewal.required'), 'renewal_required');
  assert.equal(applySubscriptionTransition('renewal_required', 'payment.succeeded'), 'active');
  assert.equal(applySubscriptionTransition('active', 'payment.refunded'), 'canceled');
  assert.equal(applySubscriptionTransition('canceled', 'subscription.expired'), 'expired');
});

test('isValidSafeHttpsUrl allows public https links and blocks unsafe/internal URLs', () => {
  assert.equal(isValidSafeHttpsUrl('https://branddb.wipo.int/en/quicksearch'), true);
  assert.equal(isValidSafeHttpsUrl('javascript:alert(1)'), false);
  assert.equal(isValidSafeHttpsUrl('http://example.com'), false);
  assert.equal(isValidSafeHttpsUrl('https://127.0.0.1/admin'), false);
  assert.equal(isValidSafeHttpsUrl('https://169.254.169.254/latest/meta-data'), false);
  assert.equal(isValidSafeHttpsUrl('https://10.0.0.5/internal'), false);
});

// ---- Tavily Search API & Graceful Fallback Tests ----
test('buildTavilySearchPayload enforces safe bounds and disables raw content', () => {
  const payload = buildTavilySearchPayload('  "Kivora" SaaS  ', 99);
  assert.equal(payload.query, '"Kivora" SaaS');
  assert.equal(payload.search_depth, 'basic');
  assert.equal(payload.max_results, 10);
  assert.equal(payload.include_answer, false);
  assert.equal(payload.include_raw_content, false);
});

test('sanitizeWebResultUrl allows http/https and blocks dangerous schemes', () => {
  assert.equal(sanitizeWebResultUrl('https://example.com/brand'), 'https://example.com/brand');
  assert.equal(sanitizeWebResultUrl('http://example.com'), 'http://example.com/');
  assert.equal(sanitizeWebResultUrl('javascript:alert(1)'), undefined);
  assert.equal(sanitizeWebResultUrl('data:text/html,hi'), undefined);
});

test('classifyTavilyFailure triggers graceful quota fallback on 432, 429, and quota errors', () => {
  const monthlyLimit = classifyTavilyFailure(432, 'This request exceeds your plan limit.');
  assert.equal(monthlyLimit.kind, 'quota_exceeded');
  assert.equal(monthlyLimit.healthStatus, 'quota_limited');
  assert.equal(monthlyLimit.cooldownMs > 0, true);

  const rateLimited = classifyTavilyFailure(429, '');
  assert.equal(rateLimited.kind, 'quota_exceeded');

  const bodyMsg = extractTavilyErrorText({ detail: { error: 'Monthly usage quota exceeded' } });
  assert.equal(classifyTavilyFailure(400, bodyMsg).kind, 'quota_exceeded');

  const authErr = classifyTavilyFailure(401, 'Invalid API key');
  assert.equal(authErr.kind, 'auth_error');
  assert.equal(authErr.healthStatus, 'error');
});

test('mapTavilyResultsToWebIntel detects exact brand conflicts and strips unsafe URLs', () => {
  const mapped = mapTavilyResultsToWebIntel({
    source: 'Web Brand Presence',
    query: '"Kivora" SaaS',
    candidateSlug: 'kivora',
    fallbackSearchUrl: 'https://duckduckgo.com/?q=kivora',
    checkedAt: '2026-12-21T00:00:00Z',
    results: [
      { title: 'Kivora - Cloud Workspace', url: 'https://kivora.com', content: 'Modern workspace app' },
      { title: 'Evil Link', url: 'javascript:alert(1)', content: 'Bad' },
    ],
  });
  assert.equal(mapped.item.status, 'potential_conflict');
  assert.equal(mapped.item.resultCount, 1);
  assert.equal(mapped.item.evidence.length, 1);
  assert.equal(mapped.exactMatches.length, 1);

  const empty = mapTavilyResultsToWebIntel({
    source: 'Web Brand Presence',
    query: '"Zylorqon" SaaS',
    candidateSlug: 'zylorqon',
    fallbackSearchUrl: 'https://duckduckgo.com/?q=zylorqon',
    checkedAt: '2026-12-21T00:00:00Z',
    results: [],
  });
  assert.equal(empty.item.status, 'available');
  assert.equal(empty.item.resultCount, 0);
});

// ---- Firebase Auth & Config Resolver Tests ----
const SAMPLE_BUNDLED_FIREBASE = {
  projectId: 'gothic-vision-pg33w',
  appId: '1:758767341226:web:bundled',
  apiKey: 'AIzaSyBundledKey',
  authDomain: 'gothic-vision-pg33w.firebaseapp.com',
  firestoreDatabaseId: 'ai-studio-db',
};

test('resolveFirebaseConfig falls back cleanly when env vars are unset or partial', () => {
  const empty = resolveFirebaseConfig({}, SAMPLE_BUNDLED_FIREBASE);
  assert.equal(empty.source, 'bundled');
  assert.equal(empty.config.projectId, 'gothic-vision-pg33w');
  assert.equal(empty.databaseId, 'ai-studio-db');
  assert.deepEqual(empty.missingRequiredEnvKeys, []);

  const partial = resolveFirebaseConfig(
    {
      VITE_FIREBASE_PROJECT_ID: 'my-prod-project',
      VITE_FIREBASE_AUTH_DOMAIN: 'my-prod-project.firebaseapp.com',
    },
    SAMPLE_BUNDLED_FIREBASE
  );
  assert.equal(partial.source, 'bundled');
  assert.equal(partial.config.projectId, 'gothic-vision-pg33w');
  assert.deepEqual(partial.missingRequiredEnvKeys, [
    'VITE_FIREBASE_API_KEY',
    'VITE_FIREBASE_APP_ID',
  ]);
});

test('resolveFirebaseConfig applies complete VITE_FIREBASE_* override and defaults databaseId to (default)', () => {
  const envResolved = resolveFirebaseConfig(
    {
      VITE_FIREBASE_API_KEY: ' AIzaSyProdKey ',
      VITE_FIREBASE_AUTH_DOMAIN: 'genamix-prod.firebaseapp.com',
      VITE_FIREBASE_PROJECT_ID: 'genamix-prod',
      VITE_FIREBASE_APP_ID: '1:123456:web:prod',
      VITE_FIREBASE_STORAGE_BUCKET: 'genamix-prod.firebasestorage.app',
    },
    SAMPLE_BUNDLED_FIREBASE
  );
  assert.equal(envResolved.source, 'env');
  assert.equal(envResolved.config.projectId, 'genamix-prod');
  assert.equal(envResolved.config.apiKey, 'AIzaSyProdKey');
  assert.equal(envResolved.databaseId, '(default)');
  assert.equal(envResolved.config.storageBucket, 'genamix-prod.firebasestorage.app');
  assert.deepEqual(envResolved.missingRequiredEnvKeys, []);
});

test('formatFirebaseAuthError maps unauthorized-domain and common auth error codes clearly', () => {
  assert.equal(
    extractFirebaseAuthCode(new Error('Firebase: Error (auth/unauthorized-domain).')),
    'auth/unauthorized-domain'
  );
  const unauthMsg = formatFirebaseAuthError(
    { code: 'auth/unauthorized-domain', message: 'Firebase: Error (auth/unauthorized-domain).' },
    { hostname: 'genamix.vercel.app', projectId: 'gothic-vision-pg33w' }
  );
  assert.match(unauthMsg, /genamix\.vercel\.app/);
  assert.match(unauthMsg, /gothic-vision-pg33w/);
  assert.match(unauthMsg, /Authorized domains/);

  assert.match(
    formatFirebaseAuthError({ code: 'auth/popup-blocked' }),
    /popup was blocked/i
  );
  assert.match(
    formatFirebaseAuthError({ code: 'auth/popup-closed-by-user' }),
    /canceled/i
  );
  assert.match(
    formatFirebaseAuthError({ code: 'auth/operation-not-allowed' }, { projectId: 'gothic-vision-pg33w' }),
    /not enabled/i
  );
  assert.match(
    formatFirebaseAuthError({ code: 'auth/invalid-credential' }),
    /Invalid email or password/i
  );
});

