'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useParams } from 'next/navigation';
import { createPublicClient } from '@/lib/supabase/client';
import {
  saveSubmission,
  getPendingSubmissions,
  getSubmissionCounts,
  markSynced,
  cacheSchema,
  getCachedSchema,
} from '@/lib/db';
import type { Submission, CachedSchema } from '@/lib/db';
import { DynamicQuickEntryForm, type FormDataCache } from '@/components/forms/DynamicQuickEntryForm';
import { Users, Database, Footprints, Loader2, AlertCircle, WifiOff, CloudOff, RefreshCw, Clock, Lock, Ticket } from 'lucide-react';
import { registerPaidVendorAtomic } from '@/lib/paidRegistration';
import { buildVendorPrefill, findVendorByPhone } from '@/lib/vendorLookup';
import { fetchEditionDays, passSummary, dayDateLabel, dayLabel, type EditionDay } from '@/lib/editionDays';
import { errorMessage, fetchWithTimeout, isTimeoutError, withTimeout } from '@/lib/async';
import { safeStorageJsonGet, safeStorageJsonSet } from '@/lib/safeStorage';

const SYNC_TIMEOUT_MS = 15_000;
/** Absolute upper bound for the initial link load, even if a query hangs. */
const LOAD_WATCHDOG_MS = 20_000;

interface LinkData {
  token: string;
  form_slug: string;
  edition_id: string;
  allowed_day_ids?: string[];
}

interface EditionData {
  id: string;
  name: string;
}

const FORM_CONFIG: Record<string, {
  label: string;
  subtitle: string;
  countLabel: string;
  icon: React.ReactNode;
  lookupEnabled: boolean;
}> = {
  paid_vendor_registration: {
    label: 'Paid Vendor Registration',
    subtitle: 'Register confirmed/paid vendors',
    countLabel: 'vendors registered',
    icon: <Users className="w-4 h-4 text-accent" />,
    lookupEnabled: true,
  },
  vendor_data_collection: {
    label: 'Field Data Collection',
    subtitle: 'Impact & Demographics Sheet',
    countLabel: 'profiles collected',
    icon: <Database className="w-4 h-4 text-accent" />,
    lookupEnabled: true,
  },
  walkin_registration: {
    label: 'Walk-in Guest Registry',
    subtitle: 'Optimized for speed entry',
    countLabel: 'walk-ins entered',
    icon: <Footprints className="w-4 h-4 text-accent" />,
    lookupEnabled: false,
  },
};

const globalFormMetaCache: Record<string, { formId: string; questions: any[] }> = {};

async function fetchFormMetaCached(supabase: NonNullable<ReturnType<typeof createPublicClient>>, slug: string) {
  if (globalFormMetaCache[slug]) return globalFormMetaCache[slug];
  if (!supabase) throw new Error('Client not initialized');
  const { data: formData, error: fErr } = await withTimeout(
    supabase
      .from('forms')
      .select('id')
      .eq('slug', slug)
      .single(),
    SYNC_TIMEOUT_MS,
    'Loading form definition'
  );

  if (fErr || !formData) throw new Error(`Form not found: ${slug}`);
  const formId = formData.id;

  const { data: questions } = await withTimeout(
    supabase
      .from('survey_questions')
      .select('id, csv_column, question_text, question_type, is_required, options, sort_order, section_id')
      .eq('form_id', formId),
    SYNC_TIMEOUT_MS,
    'Loading form questions'
  );

  const result = { formId, questions: (questions || []) as any[] };
  globalFormMetaCache[slug] = result;
  return result;
}

export default function CollectPage() {
  const params = useParams();
  const token = typeof params.token === 'string' ? params.token : '';

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [linkData, setLinkData] = useState<LinkData | null>(null);
  const [edition, setEdition] = useState<EditionData | null>(null);
  const [editionDays, setEditionDays] = useState<EditionDay[]>([]);
  const [runningCount, setRunningCount] = useState(0);
  const [syncCounts, setSyncCounts] = useState({ pending: 0, synced: 0 });
  const [pendingSubmissions, setPendingSubmissions] = useState<Submission[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [usingCachedData, setUsingCachedData] = useState(false);
  const [cachedFormData, setCachedFormData] = useState<Partial<CachedSchema> | null>(null);
  const syncIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const linkDataRef = useRef<LinkData | null>(null);
  const editionRef = useRef<EditionData | null>(null);
  const formMetaCacheRef = useRef<Record<string, { formId: string; questions: any[] }>>({});

  const [isLinkAlreadyUsed, setIsLinkAlreadyUsed] = useState(false);
  const [existingTicketData, setExistingTicketData] = useState<any | null>(null);

  const [successState, setSuccessState] = useState<{
    show: boolean;
    name?: string;
    ticketData?: {
      ticketId?: string;
      dayId?: string;
      dayNumber?: number;
      dayLabel?: string;
      dayDate?: string;
      ticketNumber: number;
      ticketCode: string;
      editionName: string;
      vendorName: string;
      businessName?: string;
      phone: string;
      category?: string;
      amountPaid?: number;
      paymentStatus?: string;
      registeredAt: string;
      tickets?: any[];
    };
    onAddAnother: () => void;
  }>({ show: false, name: undefined, onAddAnother: () => {} });

  useEffect(() => {
    setSuccessState(prev => ({
      ...prev,
      onAddAnother: () => {
        setRunningCount(c => c + 1);
        setSuccessState({ show: false, name: undefined, onAddAnother: () => {} });
      },
    }));
  }, []);

  const syncPendingSubmissions = useCallback(async (showFeedback = false) => {
    if (!token) return;

    if (showFeedback) {
      setSyncing(true);
      setSyncError(null);
    }

    try {
      const supabase = createPublicClient();
      if (!supabase) {
        if (showFeedback) setSyncError('Could not connect. Please retry.');
        return;
      }

      const pending = await getPendingSubmissions(token);
      if (pending.length === 0) {
        setPendingSubmissions([]);
        return;
      }

      setPendingSubmissions(pending);

      const currentLinkData = linkDataRef.current;
      const currentEdition = editionRef.current;
      if (!currentLinkData || !currentEdition) {
        if (showFeedback) {
          setSyncError('The form is still loading. Please wait a moment and retry.');
        }
        return;
      }

      let synced = false;
      let lastFailure: unknown = null;
      for (const sub of pending) {
        try {
          await withTimeout(
            replaySubmission(supabase, sub, currentEdition, currentLinkData),
            SYNC_TIMEOUT_MS,
            'Synchronizing entry'
          );
          await markSynced(sub.id);
          synced = true;
        } catch (err) {
          lastFailure = err;
          console.error('Sync retry failed for submission:', sub.id, err);
        }
      }

      if (synced) {
        const counts = await getSubmissionCounts(token);
        setSyncCounts(counts);
        setRunningCount(c => c);
        const remaining = await getPendingSubmissions(token);
        setPendingSubmissions(remaining);
      }

      if (showFeedback && lastFailure) {
        setSyncError(
          `Some entries could not sync: ${errorMessage(lastFailure, 'please retry')}.`
        );
      }
    } catch (err) {
      console.error('Sync failed:', err);
      if (showFeedback) {
        setSyncError(`Synchronization failed: ${errorMessage(err, 'please retry')}.`);
      }
    } finally {
      if (showFeedback) setSyncing(false);
    }
  }, [token]);

  useEffect(() => {
    linkDataRef.current = linkData;
    editionRef.current = edition;
  }, [linkData, edition]);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      syncPendingSubmissions();
    };
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    setIsOnline(navigator.onLine);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [syncPendingSubmissions]);

  useEffect(() => {
    const jitter = Math.floor(Math.random() * 10000) + 25000;
    syncIntervalRef.current = setInterval(() => {
      syncPendingSubmissions();
    }, jitter);
    return () => {
      if (syncIntervalRef.current) clearInterval(syncIntervalRef.current);
    };
  }, [syncPendingSubmissions]);

  const retrySingleSubmission = useCallback(async (submission: Submission) => {
    if (!token) return;

    setSyncing(true);
    setSyncError(null);
    try {
      const supabase = createPublicClient();
      if (!supabase) throw new Error('Could not connect to the server.');

      const currentLinkData = linkDataRef.current;
      const currentEdition = editionRef.current;
      if (!currentLinkData || !currentEdition) {
        throw new Error('The form is still loading. Please wait and retry.');
      }

      await withTimeout(
        replaySubmission(supabase, submission, currentEdition, currentLinkData),
        SYNC_TIMEOUT_MS,
        'Synchronizing entry'
      );
      await markSynced(submission.id);
      const counts = await getSubmissionCounts(token);
      setSyncCounts(counts);
      setRunningCount(c => c);
      const remaining = await getPendingSubmissions(token);
      setPendingSubmissions(remaining);
    } catch (err) {
      console.error('Retry single failed:', err);
      setSyncError(`Could not sync this entry: ${errorMessage(err, 'please retry')}.`);
    } finally {
      setSyncing(false);
    }
  }, [token]);

  const manualSyncAll = useCallback(async () => {
    await syncPendingSubmissions(true);
  }, [syncPendingSubmissions]);

  useEffect(() => {
    if (!token) return;
    getSubmissionCounts(token).then(setSyncCounts).catch(() => {});
    getPendingSubmissions(token).then(setPendingSubmissions).catch(() => {});
  }, [token, runningCount]);

  // Absolute watchdog: no matter which promise stalls, the loading screen ends.
  const loadingRef = useRef(loading);
  useEffect(() => {
    loadingRef.current = loading;
  }, [loading]);

  useEffect(() => {
    if (!token) return;
    const timer = setTimeout(() => {
      if (!loadingRef.current) return;
      setLoading(false);
      setError(
        'This form took too long to load. Check your connection and tap Retry.'
      );
    }, LOAD_WATCHDOG_MS);
    return () => clearTimeout(timer);
  }, [token, loadAttempt]);

  useEffect(() => {
    if (!token) return;

    const fetchLink = async () => {
      setLoading(true);
      setError(null);
      try {
        const supabase = createPublicClient();
        if (!supabase) throw new Error('Client not initialized');

        let linkResult: any = null;
        let linkErr: any = null;
        const richLink = await withTimeout(
          supabase
            .from('form_links')
            .select('token, form_slug, edition_id, expires_at, allowed_day_ids')
            .eq('token', token)
            .single(),
          SYNC_TIMEOUT_MS,
          'Loading registration link'
        );
        if (richLink.error) {
          // Pre-migration fallback: the column does not exist yet.
          const basicLink = await withTimeout(
            supabase
              .from('form_links')
              .select('token, form_slug, edition_id, expires_at')
              .eq('token', token)
              .single(),
            SYNC_TIMEOUT_MS,
            'Loading registration link'
          );
          linkResult = basicLink.data;
          linkErr = basicLink.error;
        } else {
          linkResult = richLink.data;
          linkErr = richLink.error;
        }

        if (linkErr || !linkResult) {
          throw new Error('Invalid or expired link. Please request a new collection link from your supervisor.');
        }

        if (!FORM_CONFIG[linkResult.form_slug]) {
          throw new Error('Unknown form type for this link.');
        }

        // Check if link was already used / expired
        const isExpired = linkResult.expires_at && new Date(linkResult.expires_at) <= new Date();
        if (isExpired) {
          setIsLinkAlreadyUsed(true);

          // Only the device that completed registration can reopen the pass:
          // the ticket is read from this browser's local cache. Any other
          // device sees the "link already redeemed" screen and can never
          // register again with this token.
          try {
            const parsed = safeStorageJsonGet<any>(`ticket_${token}`);
            if (parsed) {
              setExistingTicketData(parsed);
              setSuccessState({
                show: true,
                name: parsed.vendorName,
                ticketData: parsed,
                onAddAnother: () => {},
              });
            }
          } catch {}

          // Fetch edition data so the ticket header renders nicely. Run both
          // lookups together — they do not depend on each other.
          const [{ data: editionData }, days] = await withTimeout(
            Promise.all([
              supabase
                .from('market_days')
                .select('id, name')
                .eq('id', linkResult.edition_id)
                .single(),
              fetchEditionDays(supabase, linkResult.edition_id),
            ]),
            SYNC_TIMEOUT_MS,
            'Loading event details'
          );
          if (editionData) setEdition(editionData);
          setEditionDays(days);

          setLinkData(linkResult);
          setLoading(false);
          return;
        }

        setLinkData(linkResult);

        // Fetch the edition header and its days concurrently instead of
        // stacking two round trips before the form can render.
        const [editionResult, days] = await withTimeout(
          Promise.all([
            supabase
              .from('market_days')
              .select('id, name')
              .eq('id', linkResult.edition_id)
              .single(),
            fetchEditionDays(supabase, linkResult.edition_id),
          ]),
          SYNC_TIMEOUT_MS,
          'Loading event details'
        );

        const { data: editionData, error: edErr } = editionResult;
        if (edErr || !editionData) {
          throw new Error('Edition not found for this link.');
        }

        setEdition(editionData);
        setEditionDays(days);
        setUsingCachedData(false);

        cacheSchema({
          token,
          edition_id: linkResult.edition_id,
          form_slug: linkResult.form_slug,
          link_data: linkResult,
          edition: editionData,
          questions: [],
          sections: [],
          question_logic: [],
          section_logic: [],
          prefill_defaults: {},
        }).catch(() => {});
      } catch (err: unknown) {
        const isNetworkError =
          err instanceof TypeError ||
          (err instanceof Error &&
            (err.message.includes('fetch') ||
              err.message.includes('network') ||
              err.message.includes('Failed to fetch') ||
              err.message.includes('Load failed') ||
              err.message.includes('NetworkError')));

        if (isNetworkError) {
          const cached = await getCachedSchema(token);
          if (cached) {
            setLinkData(cached.link_data as LinkData);
            setEdition(cached.edition as EditionData);
            setUsingCachedData(true);
            setCachedFormData(cached);
            return;
          }
          setError('No connection — no cached version of this form available. Please connect to the internet and tap Retry.');
        } else {
          setError(errorMessage(err, 'Failed to load link'));
        }
      } finally {
        setLoading(false);
      }
    };

    fetchLink();
  }, [token, loadAttempt]);

  const handleFormDataCached = useCallback(
    (data: {
      questions: unknown[];
      sections: unknown[];
      questionRules: unknown[];
      sectionRules: unknown[];
      prefillDefaults?: Record<string, string>;
    }) => {
      if (!linkData) return;
      if (data.questions && data.questions.length > 0) {
        formMetaCacheRef.current[linkData.form_slug] = {
          formId: (data.questions[0] as any)?.form_id || formMetaCacheRef.current[linkData.form_slug]?.formId || '',
          questions: data.questions as any[],
        };
      }
      cacheSchema({
        token,
        edition_id: linkData.edition_id,
        form_slug: linkData.form_slug,
        link_data: linkData,
        edition,
        questions: data.questions,
        sections: data.sections,
        question_logic: data.questionRules,
        section_logic: data.sectionRules,
        prefill_defaults: data.prefillDefaults || {},
      }).catch(() => {});
    },
    [token, linkData, edition]
  );

  const handlePhoneLookup = useCallback(async (phone: string): Promise<{ data: Record<string, string>; autofilledFields: string[] } | null> => {
    try {
      const supabase = createPublicClient();
      if (!supabase) return null;

      // Shared with admin quick entry. Finds the vendor regardless of whether
      // the paid registration stored 0746..., 746... or +256746..., prefers the
      // profile registered for this edition, and reuses the vendor's most
      // recent survey answers (current edition first, then past editions).
      const prefill = await withTimeout(
        buildVendorPrefill(supabase, phone, edition?.id ?? null),
        SYNC_TIMEOUT_MS,
        'Looking up vendor'
      );

      if (!prefill.vendorId) return null;
      return {
        data: prefill.data,
        autofilledFields: prefill.autofilledFields,
      };
    } catch {
      return null;
    }
  }, [edition?.id]);

  const handlePaidSubmit = useCallback(
    async (answers: Record<string, string>, submissionId?: string): Promise<{ synced: boolean; message?: string; name?: string; ticketData?: any }> => {
      if (!edition) throw new Error('No edition');

      const applyTicket = (ticketData: any) => {
        safeStorageJsonSet(`ticket_${token}`, ticketData);
        setRunningCount(c => c + 1);
        setSuccessState({
          show: true,
          name: ticketData.vendorName || ticketData.businessName,
          ticketData,
          onAddAnother: () => {},
        });
        return {
          synced: true,
          name: ticketData.businessName || ticketData.vendorName,
          ticketData,
        };
      };

      // 1. Prefer the atomic server-side endpoint (service role).
      try {
        const res = await fetchWithTimeout(
          '/api/collect/paid-register',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              token,
              edition_id: edition.id,
              edition_name: edition.name,
              answers,
              submission_id: submissionId,
            }),
          },
          SYNC_TIMEOUT_MS,
          'Registering vendor'
        );

        const data = await withTimeout(
          res.json().catch(() => ({} as any)),
          SYNC_TIMEOUT_MS,
          'Reading registration response'
        );
        if (res.ok && data.success && data.ticketData) {
          return applyTicket(data.ticketData);
        }
        if (res.status === 400) {
          throw new Error(data.error || 'Registration failed');
        }
        // 503 / other server error → fall through to the client-side atomic path.
      } catch (apiErr: any) {
        const msg = apiErr?.message || '';
        const isNetwork =
          apiErr instanceof TypeError ||
          msg.includes('fetch') ||
          msg.includes('network') ||
          msg.includes('Failed to fetch') ||
          msg.includes('timed out');
        if (!isNetwork) throw apiErr;
      }

      // 2. Client-side atomic fallback: same DB function, so concurrency and
      //    idempotency guarantees hold even when the API route is unreachable.
      const supabase = createPublicClient();
      if (!supabase) throw new Error('Client not initialized');

      const ticketData = await withTimeout(
        registerPaidVendorAtomic(supabase, {
          token,
          editionId: edition.id,
          editionName: edition.name,
          answers,
        }),
        SYNC_TIMEOUT_MS,
        'Issuing ticket'
      );

      return applyTicket(ticketData);
    },
    [edition, token]
  );

  const handleCollectionSubmit = useCallback(
    async (answers: Record<string, string>, submissionId?: string): Promise<{ synced: boolean; message?: string; name?: string }> => {
      if (!edition) throw new Error('No edition');

      const responseId = submissionId || crypto.randomUUID();

      const supabase = createPublicClient();
      if (!supabase) throw new Error('Client not initialized');

      const phone = answers.phone || answers.phone_number || '';
      const contactName = answers.contact_name || answers.full_name || answers.name || '';

      // Resolve the vendor with the same tolerant phone matching used by the
      // form lookup, so a paid vendor is never duplicated as a new vendor.
      const matchedVendor = await withTimeout(
        findVendorByPhone(supabase, phone, edition.id),
        SYNC_TIMEOUT_MS,
        'Matching vendor'
      );

      let vendorId: string;
      if (matchedVendor) {
        vendorId = matchedVendor.id;
      } else {
        const businessName = answers.business_name || '';
        const { data: newVendor, error: vErr } = await withTimeout(
          supabase
            .from('vendors')
            .insert({
              business_name: businessName || contactName || 'Unknown Vendor',
              contact_name: contactName,
              phone,
              email: answers.email || '',
              category: answers.business_category || '',
              is_active: true,
            })
            .select(),
          SYNC_TIMEOUT_MS,
          'Creating vendor'
        );
        if (vErr || !newVendor || newVendor.length === 0) {
          throw new Error('Failed to create vendor: ' + (vErr?.message || 'unknown'));
        }
        vendorId = newVendor[0].id;
      }

      const { formId, questions } = await fetchFormMetaCached(supabase, 'vendor_data_collection');

      const questionSnapshot = (questions || []).map((q: any) => ({
        id: q.id,
        question_text: q.question_text,
        question_type: q.question_type,
        is_required: q.is_required,
        csv_column: q.csv_column,
        options: q.options,
        sort_order: q.sort_order,
        section_id: q.section_id,
      }));

      try {
        const snapshotPayload: Record<string, any> = {
          id: responseId,
          form_id: formId,
          context_type: 'market_day',
          context_id: edition.id,
          vendor_id: vendorId,
          source: 'link',
          submitted_at: new Date().toISOString(),
        };
        if (questionSnapshot.length > 0) {
          snapshotPayload.form_schema_snapshot = questionSnapshot;
        }

        const { error: resError } = await withTimeout(
          supabase.from('survey_responses').insert(snapshotPayload),
          SYNC_TIMEOUT_MS,
          'Saving response'
        );
        if (resError && resError.code === '23505') {
          // duplicate key — already exists
        } else if (resError) {
          throw resError;
        }
      } catch (snapshotErr: any) {
        const isColumnMissing =
          snapshotErr?.code === '42703' ||
          (typeof snapshotErr?.message === 'string' &&
            snapshotErr.message.includes('form_schema_snapshot'));
        if (isColumnMissing) {
          const { error: fallbackErr } = await withTimeout(
            supabase.from('survey_responses').insert({
              id: responseId,
              form_id: formId,
              context_type: 'market_day',
              context_id: edition.id,
              vendor_id: vendorId,
              source: 'link',
              submitted_at: new Date().toISOString(),
            }),
            SYNC_TIMEOUT_MS,
            'Saving response'
          );
          if (fallbackErr && fallbackErr.code === '23505') {
            // duplicate — already exists
          } else if (fallbackErr) {
            throw fallbackErr;
          }
        } else {
          throw snapshotErr;
        }
      }

      if (questions && questions.length > 0) {
        const answersToInsert: { response_id: string; question_id: string; answer: string }[] = [];
        for (const q of questions) {
          const val = answers[q.csv_column];
          if (val !== undefined && val !== null && val !== '') {
            answersToInsert.push({
              response_id: responseId,
              question_id: q.id,
              answer: String(val),
            });
          }
        }
        if (answersToInsert.length > 0) {
          const { error: ansErr } = await withTimeout(
            supabase.from('survey_answers').insert(answersToInsert),
            SYNC_TIMEOUT_MS,
            'Saving answers'
          );
          if (ansErr && ansErr.code === '23505') {
            // duplicate — already synced
          } else if (ansErr) {
            throw new Error(ansErr.message);
          }
        }
      }

      // Auto-create walk-in record — surveyed vendor counts as present
      const walkinPayload: Record<string, unknown> = {
        id: responseId,
        market_day_id: edition.id,
        full_name: contactName,
        phone,
        email: answers.email || '',
        business_type: answers.business_category || '',
        age: answers.age ? parseInt(answers.age) : null,
        recorded_at: new Date().toISOString(),
      };
      const { error: walkErr } = await withTimeout(
        supabase.from('walkins').insert(walkinPayload),
        SYNC_TIMEOUT_MS,
        'Saving walk-in'
      );
      if (walkErr && walkErr.code !== '23505') {
        console.error('Auto-walkin insert failed:', walkErr);
      }

      setRunningCount(c => c + 1);
      setSuccessState({
        show: true,
        name: contactName,
        onAddAnother: () => {
          setRunningCount(c => c + 1);
          setSuccessState({ show: false, name: undefined, onAddAnother: () => {} });
        },
      });

      return { synced: true };
    },
    [edition]
  );

  const handleWalkinSubmit = useCallback(
    async (answers: Record<string, string>, submissionId?: string): Promise<{ synced: boolean; message?: string; name?: string }> => {
      if (!edition) throw new Error('No edition');

      const walkinId = submissionId || crypto.randomUUID();

      const supabase = createPublicClient();
      if (!supabase) throw new Error('Client not initialized');

      const fullName = answers.full_name || 'Anonymous Visitor';
      const phone = answers.phone || answers.phone_number || '';
      const email = answers.email || '';
      const businessType = answers.business_type || '';
      const age = answers.age ? parseInt(answers.age) : null;

      const { error: walkinErr } = await withTimeout(
        supabase.from('walkins').insert({
          id: walkinId,
          market_day_id: edition.id,
          full_name: fullName,
          phone,
          email,
          business_type: businessType,
          age,
          recorded_at: new Date().toISOString(),
        }),
        SYNC_TIMEOUT_MS,
        'Saving walk-in'
      );

      if (walkinErr && walkinErr.code === '23505') {
        // duplicate key — already synced
      } else if (walkinErr) {
        throw new Error('Failed to log walk-in: ' + walkinErr.message);
      }

      setRunningCount(c => c + 1);
      setSuccessState({
        show: true,
        name: fullName,
        onAddAnother: () => {
          setRunningCount(c => c + 1);
          setSuccessState({ show: false, name: undefined, onAddAnother: () => {} });
        },
      });

      return { synced: true };
    },
    [edition]
  );

  const handleSubmit = useCallback(
    async (answers: Record<string, string>): Promise<{ synced: boolean; message?: string; name?: string }> => {
      if (!linkData || !edition) return { synced: false, message: 'Form not ready' };

      const submissionId = crypto.randomUUID();

      const submission: Submission = {
        id: submissionId,
        token,
        form_slug: linkData.form_slug,
        edition_id: edition.id,
        data: answers,
        status: 'pending',
        created_at: new Date(),
      };

      try {
        await saveSubmission(submission);
      } catch (storageError) {
        // db.ts already falls back to memory; this is a last line of defence.
        console.warn('Local save failed:', storageError);
      }
      setSyncCounts(await getSubmissionCounts(token));

      try {
        let result: { synced: boolean; message?: string; name?: string };
        switch (linkData.form_slug) {
          case 'paid_vendor_registration':
            result = await withTimeout(
              handlePaidSubmit(answers, submissionId),
              SYNC_TIMEOUT_MS,
              'Registering vendor'
            );
            break;
          case 'vendor_data_collection':
            result = await withTimeout(
              handleCollectionSubmit(answers, submissionId),
              SYNC_TIMEOUT_MS,
              'Saving collection sheet'
            );
            break;
          case 'walkin_registration':
            result = await withTimeout(
              handleWalkinSubmit(answers, submissionId),
              SYNC_TIMEOUT_MS,
              'Saving walk-in'
            );
            break;
          default:
            throw new Error('Unknown form');
        }

        await markSynced(submissionId);
        setSyncCounts(await getSubmissionCounts(token));
        setPendingSubmissions(await getPendingSubmissions(token));
        setSyncError(null);
        return result;
      } catch (err: unknown) {
        setSyncCounts(await getSubmissionCounts(token));
        setPendingSubmissions(await getPendingSubmissions(token));
        const message = errorMessage(err, '');
        const isNetworkError =
          err instanceof TypeError ||
          isTimeoutError(err) ||
          (err instanceof Error &&
            (err.message.includes('fetch') ||
              err.message.includes('network') ||
              err.message.includes('Failed to fetch') ||
              err.message.includes('Load failed') ||
              message.includes('timed out')));
        if (isNetworkError) {
          const name =
            answers.contact_name || answers.full_name || answers.name || '';
          return { synced: false, message: 'Saved locally — will sync when back online', name };
        }
        throw err;
      }
    },
    [linkData, edition, token, handlePaidSubmit, handleCollectionSubmit, handleWalkinSubmit]
  );

  if (loading) {
    return (
      <div className="min-h-dvh bg-bg flex flex-col items-center justify-center space-y-4">
        <Loader2 className="w-8 h-8 animate-spin text-accent" />
        <p className="text-xs text-text-secondary">Loading collection form...</p>
      </div>
    );
  }

  if (isLinkAlreadyUsed && !existingTicketData) {
    return (
      <div className="min-h-dvh bg-bg flex flex-col items-center justify-center p-6 text-center select-none">
        <div className="bg-white border border-border rounded-xl max-w-md w-full p-8 shadow-modal relative overflow-hidden">
          <div className="w-16 h-16 bg-amber/10 border border-amber/20 rounded-full flex items-center justify-center mx-auto mb-4 text-amber">
            <Lock className="w-7 h-7" />
          </div>
          <h2 className="text-base font-bold text-text-primary mb-1">Registration Link Closed</h2>
          <span className="text-[10px] font-semibold text-amber uppercase tracking-wider bg-amber/10 px-2 py-0.5 rounded border border-amber/20 inline-block mb-4">
            Single-Use Link Already Redeemed
          </span>
          <p className="text-xs text-text-secondary leading-relaxed mb-6">
            This one-time registration link has already been used to register a vendor and cannot be submitted again.
            Each vendor admission ticket requires a unique, active registration link.
          </p>
          <div className="bg-bg-elevated border border-border rounded-lg p-3 text-[11px] text-text-secondary text-left">
            <p className="text-text-primary font-semibold mb-1">Need assistance?</p>
            <p>If you have already registered and need your ticket pass, please check the device where you completed registration or contact the event organizers.</p>
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-dvh bg-bg flex flex-col items-center justify-center space-y-4 p-6 text-center">
        <AlertCircle className="w-10 h-10 text-red" />
        <h2 className="text-sm font-bold text-text-primary">Link Error</h2>
        <p className="text-xs text-text-secondary text-center max-w-md">{error}</p>
        <button
          type="button"
          onClick={() => {
            setError(null);
            setLoading(true);
            setLoadAttempt((attempt) => attempt + 1);
          }}
          className="mt-2 inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 text-xs font-bold text-white cursor-pointer"
        >
          <RefreshCw className="w-4 h-4" />
          Retry
        </button>
      </div>
    );
  }

  if (!linkData || !edition) return null;

  const config = FORM_CONFIG[linkData.form_slug];
  const allowedDayIds = linkData.allowed_day_ids || [];
  // Empty day scope is only valid when the edition really has one day. On a
  // multi-day edition it is a broken/link-without-days case: fail closed rather
  // than silently showing every day.
  const assignedDays =
    allowedDayIds.length === 0 && editionDays.length > 1
      ? []
      : editionDays.filter(
          (d) => allowedDayIds.length === 0 || allowedDayIds.includes(d.id)
        );
  const assignedPassLabel =
    linkData.form_slug === 'paid_vendor_registration' && assignedDays.length > 0
      ? passSummary(assignedDays)
      : '';

  return (
    <div className="min-h-dvh bg-bg flex flex-col">
      <header className="border-b border-border bg-white px-4 sm:px-6 py-3 flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 bg-accent-soft border border-accent/30 rounded flex items-center justify-center">
            <span className="text-accent text-xs font-bold">Q</span>
          </div>
          <div>
            <h1 className="text-xs font-bold text-text-primary uppercase tracking-wider">Quonnect Data Collection</h1>
            <p className="text-[10px] text-text-secondary">{edition.name}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-[10px] text-green bg-green-muted px-2 py-1 rounded border border-green/20 font-semibold">
            {syncCounts.pending + syncCounts.synced} collected
          </span>
          {syncCounts.pending > 0 && (
            <button
              onClick={manualSyncAll}
              disabled={syncing || isOnline === false && navigator.onLine === false}
              className="text-[10px] text-amber bg-amber-muted px-2 py-1 rounded border border-amber/20 font-semibold flex items-center gap-1 cursor-pointer hover:bg-amber/20 transition-colors disabled:opacity-50"
            >
              {syncing ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <CloudOff className="w-3 h-3" />
              )}
              {syncCounts.pending} pending
            </button>
          )}
          {syncCounts.synced > 0 && (
            <span className="hidden sm:inline text-[10px] text-text-secondary bg-slate-100 px-2 py-1 rounded border border-border font-semibold">
              {syncCounts.synced} synced
            </span>
          )}
          {syncCounts.pending > 0 && !syncing && (
            <button
              onClick={manualSyncAll}
              className="text-[10px] text-accent bg-accent-soft px-2 py-1 rounded border border-accent/30 font-semibold flex items-center gap-1 cursor-pointer hover:bg-sky-100 transition-colors"
            >
              <RefreshCw className="w-3 h-3" />
              Sync Now
            </button>
          )}
          {!isOnline && (
            <span className="text-[10px] text-red bg-red-muted px-2 py-1 rounded border border-red/20 font-semibold flex items-center gap-1">
              <WifiOff className="w-3 h-3" />
              Offline
            </span>
          )}
        </div>
      </header>

      {usingCachedData && (
        <div className="bg-amber/10 border-b border-amber/20 px-4 sm:px-6 py-2 text-center">
          <p className="text-[10px] text-amber font-medium flex items-center justify-center gap-1.5">
            <WifiOff className="w-3 h-3" />
            Using cached form — data will sync when back online
          </p>
        </div>
      )}

      {syncError && (
        <div className="bg-red/10 border-b border-red/20 px-4 sm:px-6 py-2">
          <div className="max-w-[560px] mx-auto flex flex-wrap items-center justify-between gap-2">
            <p className="text-[10px] text-red font-medium flex items-center gap-1.5">
              <AlertCircle className="w-3 h-3 shrink-0" />
              {syncError}
            </p>
            <button
              type="button"
              onClick={manualSyncAll}
              disabled={syncing}
              className="text-[10px] text-red bg-white px-2 py-1 rounded border border-red/30 font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className="w-3 h-3" />
              Retry
            </button>
          </div>
        </div>
      )}

      {pendingSubmissions.length > 0 && (
        <div className="bg-white border-b border-border px-4 sm:px-6 py-3">
          <div className="max-w-[560px] mx-auto">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-[10px] font-bold text-amber uppercase tracking-wider flex items-center gap-1.5">
                <Clock className="w-3 h-3" />
                Pending Sync ({pendingSubmissions.length})
              </h3>
            </div>
            <div className="space-y-1.5 max-h-[200px] overflow-y-auto">
              {pendingSubmissions.map(sub => {
                const name = sub.data.contact_name || sub.data.full_name || sub.data.name || sub.data.business_name || 'Unknown';
                const phone = sub.data.phone || sub.data.phone_number || '';
                const time = new Date(sub.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                return (
                  <div
                    key={sub.id}
                    className="flex items-center justify-between bg-slate-50 border border-border rounded px-3 py-2"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-6 h-6 bg-amber/10 border border-amber/20 rounded-full flex items-center justify-center shrink-0">
                        <CloudOff className="w-3 h-3 text-amber" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-[11px] font-semibold text-text-primary truncate">{name}</p>
                        <p className="text-[10px] text-text-secondary">{phone || 'No phone'} &middot; {time}</p>
                      </div>
                    </div>
                    <button
                      onClick={() => retrySingleSubmission(sub)}
                      disabled={syncing}
                      className="text-[10px] text-accent bg-accent-soft px-2 py-1 rounded border border-accent/20 font-semibold cursor-pointer hover:bg-sky-100 transition-colors disabled:opacity-50 shrink-0 flex items-center gap-1"
                    >
                      {syncing ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3 h-3" />
                      )}
                      Retry
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <main className="flex-1 flex items-start justify-center p-3 sm:p-6 pt-10">
        <div className="w-full max-w-[560px]">
          {assignedPassLabel && (
            <div className="mb-3 rounded-xl border border-accent/25 bg-accent-soft px-4 py-3 text-left">
              <p className="text-[10px] font-bold uppercase tracking-widest text-accent">
                Paid admission
              </p>
              <p className="mt-1 text-sm font-bold text-text-primary">{assignedPassLabel}</p>
              <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
                {assignedDays.map((d) => (
                  <span key={d.id} className="text-[10px] text-text-secondary">
                    {dayLabel(d)} · {dayDateLabel(d)}
                  </span>
                ))}
              </div>
              <p className="mt-1.5 text-[10px] text-text-tertiary">
                These days were paid for and cannot be changed on this form.
              </p>
            </div>
          )}
          <DynamicQuickEntryForm
            formSlug={linkData.form_slug}
            activeEdition={edition}
            previewDayId={assignedDays[0]?.id}
            onSubmit={handleSubmit}
            onPhoneLookup={config.lookupEnabled ? handlePhoneLookup : undefined}
            successState={successState}
            runningCount={runningCount}
            formIcon={config.icon}
            formLabel={config.label}
            formSubtitle={config.subtitle}
            countLabel={config.countLabel}
            lookupEnabled={config.lookupEnabled}
            cachedData={
              usingCachedData && cachedFormData
                ? ({
                    questions: (cachedFormData.questions || []) as FormDataCache['questions'],
                    sections: (cachedFormData.sections || []) as FormDataCache['sections'],
                    questionRules: (cachedFormData.question_logic || []) as FormDataCache['questionRules'],
                    sectionRules: (cachedFormData.section_logic || []) as FormDataCache['sectionRules'],
                    prefillDefaults: (cachedFormData.prefill_defaults || {}) as FormDataCache['prefillDefaults'],
                  } as FormDataCache)
                : undefined
            }
            onFormDataCached={handleFormDataCached}
          />
        </div>
      </main>

      <footer className="border-t border-border bg-white px-6 py-2 text-center">
        <p className="text-[10px] text-text-tertiary">
          Quonnect Data System &middot; Link-based collection form
          {syncCounts.pending > 0 && (
            <>
              {' '}
              &middot;{' '}
              <span className="text-amber">{syncCounts.pending} pending sync{syncCounts.pending !== 1 ? 's' : ''}</span>
            </>
          )}
        </p>
      </footer>
    </div>
  );
}

async function replaySubmission(
  supabase: ReturnType<typeof createPublicClient>,
  submission: Submission,
  edition: EditionData,
  _linkData: LinkData
): Promise<void> {
  const answers = submission.data;

  switch (submission.form_slug) {
    case 'paid_vendor_registration': {
      // Same atomic issuance used online, so an offline queue replay can never
      // create a duplicate or a gap in ticket numbers.
      const ticket = await withTimeout(
        registerPaidVendorAtomic(supabase, {
          token: submission.token,
          editionId: edition.id,
          editionName: edition.name,
          answers,
        }),
        SYNC_TIMEOUT_MS,
        'Issuing ticket'
      );
      // Cache the issued ticket on this device so the vendor can reopen the
      // (now used) link and view/download the pass again.
      safeStorageJsonSet(`ticket_${submission.token}`, ticket);
      break;
    }

    case 'vendor_data_collection': {
      const phone = answers.phone || answers.phone_number || '';
      const contactName = answers.contact_name || answers.full_name || answers.name || '';

      const matchedVendor = await withTimeout(
        findVendorByPhone(supabase, phone, edition.id),
        SYNC_TIMEOUT_MS,
        'Matching vendor'
      );

      let vendorId: string;
      if (matchedVendor) {
        vendorId = matchedVendor.id;
      } else {
        const businessName = answers.business_name || '';
        const { data: newVendor } = await withTimeout(
          supabase
            .from('vendors')
            .insert({
              business_name: businessName || contactName || 'Unknown Vendor',
              contact_name: contactName,
              phone,
              email: answers.email || '',
              category: answers.business_category || '',
              is_active: true,
            })
            .select(),
          SYNC_TIMEOUT_MS,
          'Creating vendor'
        );
        if (!newVendor || newVendor.length === 0) throw new Error('Replay: failed to create vendor');
        vendorId = newVendor[0].id;
      }

      const { formId, questions } = await fetchFormMetaCached(supabase, 'vendor_data_collection');

      const { error: resError } = await withTimeout(
        supabase.from('survey_responses').insert({
          id: submission.id,
          form_id: formId,
          context_type: 'market_day',
          context_id: edition.id,
          vendor_id: vendorId,
          source: 'link',
          submitted_at: new Date().toISOString(),
        }),
        SYNC_TIMEOUT_MS,
        'Saving response'
      );

      if (resError && resError.code !== '23505') {
        throw new Error('Replay: ' + resError.message);
      }

      if (questions && questions.length > 0) {
        const answersToInsert: { response_id: string; question_id: string; answer: string }[] = [];
        for (const q of questions) {
          const val = answers[q.csv_column];
          if (val !== undefined && val !== null && val !== '') {
            answersToInsert.push({
              response_id: submission.id,
              question_id: q.id,
              answer: String(val),
            });
          }
        }
        if (answersToInsert.length > 0) {
          const { error: ansErr } = await withTimeout(
            supabase.from('survey_answers').insert(answersToInsert),
            SYNC_TIMEOUT_MS,
            'Saving answers'
          );
          if (ansErr && ansErr.code !== '23505') throw new Error('Replay: ' + ansErr.message);
        }
      }

      // Auto-create walk-in on replay too
      const { error: replWalkErr } = await withTimeout(
        supabase.from('walkins').insert({
          id: submission.id,
          market_day_id: edition.id,
          full_name: contactName,
          phone,
          email: answers.email || '',
          business_type: answers.business_category || '',
          age: answers.age ? parseInt(answers.age) : null,
          recorded_at: new Date().toISOString(),
        }),
        SYNC_TIMEOUT_MS,
        'Saving walk-in'
      );
      if (replWalkErr && replWalkErr.code !== '23505') {
        console.error('Replay auto-walkin insert failed:', replWalkErr);
      }
      break;
    }

    case 'walkin_registration': {
      const fullName = answers.full_name || 'Anonymous Visitor';
      const phone = answers.phone || answers.phone_number || '';
      const email = answers.email || '';
      const businessType = answers.business_type || '';
      const age = answers.age ? parseInt(answers.age) : null;

      const { error: walkinErr } = await withTimeout(
        supabase.from('walkins').insert({
          id: submission.id,
          market_day_id: edition.id,
          full_name: fullName,
          phone,
          email,
          business_type: businessType,
          age,
          recorded_at: new Date().toISOString(),
        }),
        SYNC_TIMEOUT_MS,
        'Saving walk-in'
      );

      if (walkinErr && walkinErr.code !== '23505') {
        throw new Error('Replay: ' + walkinErr.message);
      }
      break;
    }
  }
}
