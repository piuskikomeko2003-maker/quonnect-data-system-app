'use client';

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useLiveMetrics } from '@/hooks/useLiveMetrics';
import { useAuth } from '@/hooks/useAuth';
import { useGateEntryQueue } from '@/hooks/useGateEntryQueue';
import { useToast } from '@/components/ui/ToastProvider';
import { useScrollLock } from '@/hooks/useScrollLock';
import { useRegion } from '@/context/RegionContext';
import { AdminShell } from '@/components/layout/AdminShell';
import { PageContainer } from '@/components/layout/PageContainer';
import { SettingsView } from '@/components/settings/SettingsView';
import StickersView from '@/components/stickers/StickersView';
import { PendingApprovalView } from '@/components/auth/PendingApprovalView';
import { importCSV } from '@/utils/csvImport';
import { resolveGender, isGenderColumn, isGenderValue } from '@/utils/gender';
import { isFirstTimer, isReturning, getAttendanceCount, attendedLastEdition, attendedRegion, isFirstTimerColumn, isAttendedLastColumn } from '@/utils/retention';
import { formatTicketCode, normalizeTicketCode } from '@/utils/ticket';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';

export interface Market {
  id: string;
  name: string;
  type: 'flagship' | 'regional' | 'pilot';
  vendorsCount: number;
}
import { isTestEdition } from '@/lib/editions';
import { getPublicAppOrigin } from '@/lib/app-url';
import {
  fetchEditionDays,
  isTicketDayToday,
  dayDateLabel,
  dayLabel,
  sortDays,
  type EditionDay,
} from '@/lib/editionDays';
import { RatingFilterKey, matchesRatingFilter } from '@/lib/ratingTiers';
import {
  canManageSection as canManageRegionSection,
  getAllowedSectionIds,
  getSectionAccess,
  isAdmin,
} from '@/lib/auth/permissions';
import { normalizeTables } from '@/lib/vendorTables';
import { buildMultiTicketData, extractPaidFields } from '@/lib/paidRegistration';
import { buildVendorPrefill, findVendorByPhone } from '@/lib/vendorLookup';
import { GreetingCard } from '@/components/dashboard/GreetingCard';
import { AlertBanner } from '@/components/dashboard/AlertBanner';
import { FilterBar, FilterState } from '@/components/dashboard/FilterBar';
import { VendorTable, Vendor } from '@/components/vendors/VendorTable';
import { CopyPhoneButton } from '@/components/vendors/CopyPhoneButton';
import { VendorDetailPanel } from '@/components/vendors/VendorDetailPanel';
import { EditVendorModal } from '@/components/vendors/EditVendorModal';
import { PaidVendorCollectionModal } from '@/components/vendors/PaidVendorCollectionModal';
import { PaidVendorDetailsModal } from '@/components/vendors/PaidVendorDetailsModal';
import { VendorFormChoiceModal } from '@/components/vendors/VendorFormChoiceModal';
import { VendorFeeEditModal } from '@/components/vendors/VendorFeeEditModal';
import { PaidVendorCsvImportModal } from '@/components/vendors/PaidVendorCsvImportModal';
import { PaidVendorImportHistoryModal } from '@/components/vendors/PaidVendorImportHistoryModal';
import { SyncSurveyVendorsModal } from '@/components/vendors/SyncSurveyVendorsModal';
import { IncompleteVendorsPanel } from '@/components/vendors/IncompleteVendorsPanel';
import { DuplicateConfirmModal } from '@/components/ui/DuplicateConfirmModal';
import { VendorRatingModal } from '@/components/vendors/VendorRatingModal';
import { BulkRatingModal } from '@/components/vendors/BulkRatingModal';
import { VendorExportModal } from '@/components/vendors/VendorExportModal';
import { VendorRatingsView } from '@/components/vendors/VendorRatingsView';
import { QuickEntryPanel } from '@/components/forms/QuickEntryPanel';
import { FormBuilderShell } from '@/components/formbuilder/FormBuilderShell';
import { FormBuilderPanel } from '@/components/formbuilder/FormBuilderPanel';
import { FormCard } from '@/components/formbuilder/FormCard';
import { FormPreview } from '@/components/formbuilder/FormPreview';
import { MarketConfigurationPanel } from '@/components/dashboard/MarketConfigurationPanel';
import { DataAuditPanel } from '@/components/dashboard/DataAuditPanel';
import { JobsSupportedPanel } from '@/components/dashboard/JobsSupportedPanel';
import { FinanceDashboard } from '@/components/finance/FinanceDashboard';
import { Question, FormTemplate } from '@/components/formbuilder/types';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { AnimatedNumber } from '@/components/ui/AnimatedNumber';
import {
  Users,
  Footprints,
  Database,
  ClipboardList,
  Zap,
  AlertTriangle,
  FileText,
  Link as LinkIcon,
  Check,
  Plus,
  TrendingUp,
  BarChart3,
  Tag,
  Heart,
  HelpCircle,
  Copy,
  Info,
  X,
  Filter,
  Map,
  ChevronRight,
  Loader2,
  CreditCard,
  ArrowUpRight,
  RotateCcw,
  Upload,
  Search,
  History,
  Trash2,
  Ban,
  Edit3,
  DoorOpen,
  ShieldCheck,
  RefreshCw,
  AlertCircle,
  ArrowUpDown,
  LayoutGrid,
  CalendarDays,
} from 'lucide-react';

const CustomGrowthTooltip = ({ active, payload, label }: any) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-white border border-border rounded-lg p-3 shadow-xl min-w-32 text-xs space-y-1.5 select-none">
      <p className="text-xs text-text-tertiary mb-2 border-b border-border pb-1">{label}</p>
      <div className="space-y-1">
        {payload.map((entry: any, i: number) => (
          <div key={i} className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-1.5 text-text-secondary font-medium">
              <span className="w-2 h-2 rounded-full inline-block shrink-0" style={{ background: entry.color || entry.fill }} />
              {entry.name}
            </span>
            <span className="text-xs font-semibold text-text-primary">
              {Number(entry.value).toLocaleString()}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

// ==========================================
// 1. PROJECT BUSINESS CONSTANTS
// ==========================================

const BUSINESS_TYPES = ['Food', 'Fashion', 'Crafts', 'Beauty', 'Electronics', 'Agriculture'];


/**
 * Loads every vendor that has at least one survey response anywhere in the
 * system, plus a per-vendor response count. Used by the Vendors Directory to
 * tick vendors with survey data and to back-fill their profile fields from
 * historical survey answers.
 */
const fetchAllSurveyVendorIds = async (
  supabase: ReturnType<typeof createClient>
): Promise<{
  ids: Set<string>;
  counts: Map<string, number>;
  lastSeen: Map<string, { at: string; editionName: string }>;
}> => {
  const ids = new Set<string>();
  const counts = new globalThis.Map<string, number>();
  const lastSeen = new globalThis.Map<string, { at: string; editionName: string }>();
  const pageSize = 1000;
  let from = 0;

  while (true) {
    const { data, error } = await supabase
      .from('survey_responses')
      .select('vendor_id, submitted_at, market_days ( name, event_date )')
      .order('id', { ascending: true })
      .range(from, from + pageSize - 1);

    if (error) throw error;

    (data || []).forEach((row: any) => {
      if (!row.vendor_id) return;
      const marketDay = Array.isArray(row.market_days) ? row.market_days[0] : row.market_days;
      // Staging/load-test responses are not real survey history.
      if (marketDay && isTestEdition(marketDay)) return;

      ids.add(row.vendor_id);
      counts.set(row.vendor_id, (counts.get(row.vendor_id) || 0) + 1);

      const at = row.submitted_at || '';
      const current = lastSeen.get(row.vendor_id);
      if (marketDay?.name && at && (!current || at > current.at)) {
        lastSeen.set(row.vendor_id, { at, editionName: marketDay.name });
      }
    });

    if (!data || data.length < pageSize) break;
    from += pageSize;
  }

  return { ids, counts, lastSeen };
};

const getVendorDetailData = (vendor: any) => {
  if (!vendor) return undefined;
  return {
    id: vendor.id,
    name: vendor.name,
    phone: vendor.phone,
    status: vendor.status,
    businessName: vendor.businessName,
    rating: vendor.rating,
    ratingNote: vendor.ratingNote,
    avgRating: vendor.avgRating,
    ratedEditionsCount: vendor.ratedEditionsCount,
    editionAvgRating: vendor.editionAvgRating,
    editionWeeksRated: vendor.editionWeeksRated,
    hasSurveyData: vendor.hasSurveyData,
    surveyResponseCount: vendor.surveyResponseCount,
    avatarInitials: vendor.name.split(' ').map((n: string) => n[0]).join('').substring(0, 2).toUpperCase(),
    // Real attendance history and edition attributes are loaded per vendor
    // when the drawer opens (see the effect below). Never invent editions.
    attendanceHistory: [],
    editionAttributes: [],
    dataGaps: !vendor.employeeCount || !vendor.businessType ? ['Employee Count', 'Business Classification'] : []
  };
};

export default function Home() {
  const [mounted, setMounted] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const {
    activeRegion,
    activeEdition,
    regions: ctxRegions,
    switchRegion,
    loadingRegions,
    editions: ctxEditions,
    setActiveEdition,
    isRegionLocked,
  } = useRegion();
  const { email, role, profile, firstName, name, loading: authLoading, isPending, signOut, refreshProfile } = useAuth();
  const sectionPermissions = profile?.section_permissions ?? {};

  const { addToast } = useToast();

  const fileInputRef1 = useRef<HTMLInputElement>(null);
  const fileInputRef2 = useRef<HTMLInputElement>(null);

  const handleCreateRegionFromName = async (name: string) => {
    try {
      const supabase = createClient();
      if (!supabase) return;
      const slug = name.toLowerCase().trim().replace(/[^a-z0-9 -]/g, '').replace(/\s+/g, '-');
      const { data, error: rErr } = await supabase
        .from('regions')
        .insert([{ name, slug, is_active: true }])
        .select()
        .single();
      if (rErr) throw rErr;
      alert(`Region "${name}" created successfully!`);
      if (data) {
        switchRegion({
          id: data.id,
          name: data.name,
          slug: data.slug,
          is_active: data.is_active
        });
      }
    } catch (e: any) {
      alert(`Error creating region: ${e.message}`);
    }
  };

  // Navigation States
  const [activeNav, setActiveNav] = useState('overview');

  // Regional Managers only see the sections an admin granted them. Every other
  // role keeps the existing unrestricted navigation.
  const allowedNavIds = useMemo(
    () => getAllowedSectionIds(role, sectionPermissions),
    [role, sectionPermissions]
  );

  useEffect(() => {
    if (allowedNavIds && !allowedNavIds.includes(activeNav)) {
      setActiveNav(allowedNavIds[0] ?? '__no_access__');
    }
  }, [allowedNavIds, activeNav]);

  const visibleNav =
    allowedNavIds && !allowedNavIds.includes(activeNav)
      ? allowedNavIds[0] ?? '__no_access__'
      : activeNav;

  // Market, Edition and Region State Arrays
  const [markets, setMarkets] = useState<Market[]>([]);
  const [editions, setEditions] = useState<any[]>([]);
  const [regions, setRegions] = useState<string[]>([]);
  const [surveyResponses, setSurveyResponses] = useState<any[]>([]);

  const emptyMarket: Market = {
    id: '',
    name: 'No Region Selected',
    type: 'regional',
    vendorsCount: 0
  };

  const [currentMarket, setCurrentMarket] = useState<Market>(emptyMarket);

  // Live session mock polling states
  const {
    runningCount,
    runningWalkins,
    isRefreshing,
    setRunningCount,
    setRunningWalkins,
    refreshMetrics: handleRefreshLiveCounter,
    incrementVendorsCount,
    incrementWalkinsCount,
  } = useLiveMetrics({
    initialVendorsCount: 0,
    initialWalkinsCount: 0,
  });

  // Entities lists states
  const [vendors, setVendors] = useState<any[]>([]);
  const [walkins, setWalkins] = useState<any[]>([]);
  const [loadingVendors, setLoadingVendors] = useState(true);
  const [bootTimedOut, setBootTimedOut] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Paid Vendors states
  const [paidVendors, setPaidVendors] = useState<any[]>([]);
  const [paidVendorCounts, setPaidVendorCounts] = useState({ paid: 0, unpaid: 0, revenue: 0 });
  const [loadingPaidVendors, setLoadingPaidVendors] = useState(false);
  /** 'registered' = vendor has survey response | 'pending' = no survey response yet */
  const [paidVendorTab, setPaidVendorTab] = useState<'registered' | 'pending'>('registered');
  const [paidVendorSearch, setPaidVendorSearch] = useState('');
  /** Row ordering for the paid vendors table by ticket number. */
  const [paidVendorTicketSort, setPaidVendorTicketSort] = useState<'none' | 'asc' | 'desc'>('none');
  /** 'all' = everyone | 'confirmed' = entered venue | 'awaiting' = not yet entered */
  const [paidVendorEntryFilter, setPaidVendorEntryFilter] = useState<'all' | 'confirmed' | 'awaiting'>('all');
  /** Gate list is scoped to one day at a time ('all' only for single-day editions). */
  const [gateDayId, setGateDayId] = useState<string | 'all'>('all');
  /** Business category filter for the paid vendors table. 'All' = no category filtering. */
  const [paidVendorCategoryFilter, setPaidVendorCategoryFilter] = useState('All');

  /**
   * Local desired gate-entry value per registration id. It is applied on top of
   * server data when the list refreshes, so a slow/echoed fetch can never
   * un-confirm a mark the operator just tapped. Cleared once the write settles.
   */
  const entryOverlayRef = useRef(new globalThis.Map<string, string | null>());
  /** Guards against older list fetches overwriting newer ones. */
  const paidVendorsFetchSeqRef = useRef(0);

  /**
   * Same idea as entryOverlayRef, but keyed by ticket id for per-day passes.
   * Applied on every refresh so a slow fetch cannot visually undo a tap.
   */
  const ticketEntryOverlayRef = useRef(new globalThis.Map<string, string | null>());
  /** Latest desired value per ticket; the queue only ever sends this. */
  const ticketEntryDesiredRef = useRef(new globalThis.Map<string, string | null>());
  /** Ticket ids with an in-flight write, so taps join the queue instead of racing. */
  const ticketEntryRunningRef = useRef(new globalThis.Set<string>());
  const [savingTicketIds, setSavingTicketIds] = useState<globalThis.Set<string>>(() => new globalThis.Set());

  // Inline "tables" editing on the paid vendors list (admin only). Tables are
  // counted per paid day, so the editor remembers which day it is editing.
  const [editingTablesId, setEditingTablesId] = useState<string | null>(null);
  const [editingTablesDayId, setEditingTablesDayId] = useState<string | null>(null);
  const [tablesDraft, setTablesDraft] = useState('');
  const [savingTablesId, setSavingTablesId] = useState<string | null>(null);
  const [tablesEditError, setTablesEditError] = useState<string | null>(null);
  const canEditTables = isAdmin(role) || canManageRegionSection(role, sectionPermissions, 'paid-vendors');
  const canManageFinance = isAdmin(role) || canManageRegionSection(role, sectionPermissions, 'finance');
  const canManageVendors = isAdmin(role) || canManageRegionSection(role, sectionPermissions, 'vendors');
  const canManageRatings = isAdmin(role) || canManageRegionSection(role, sectionPermissions, 'ratings');
  // Quick Entry has no read-only mode — granting the section at all (view or
  // manage) enables the data-entry forms and edition link generation.
  const canManageQuickEntry =
    isAdmin(role) || getSectionAccess(sectionPermissions, 'quick-entry') !== null;
  const canManagePaidVendors = isAdmin(role) || canManageRegionSection(role, sectionPermissions, 'paid-vendors');
  const canManageWalkins = isAdmin(role) || canManageRegionSection(role, sectionPermissions, 'walkins');

  // Quick mark-entry from search: matches show in a dropdown with a Mark Entry button.
  const [showPaidVendorDropdown, setShowPaidVendorDropdown] = useState(false);
  const paidVendorSearchWrapRef = useRef<HTMLDivElement | null>(null);
  const paidVendorSearchInputRef = useRef<HTMLInputElement | null>(null);
  /** Row to scroll to after a search result is tapped. */
  const [highlightedVendorId, setHighlightedVendorId] = useState<string | null>(null);

  // Overview live counts
  const [overviewCounts, setOverviewCounts] = useState({ paidVendors: 0, walkins: 0, surveyResponses: 0 });

  // Overview filter bar state
  const [overviewGender, setOverviewGender] = useState<'all' | 'Female' | 'Male'>('all');

  interface OverviewMetrics {
    paidVendorCount: number;
    /** Vendors with payment_status='paid' who also have a survey_response for this edition */
    paidRegisteredCount: number;
    /** Vendors with payment_status='paid' but no survey_response for this edition */
    paidPendingCount: number;
    walkinCount: number;
    /** Manual estimated total attendance for the active edition (dashboard headline). */
    walkinEstimateTotal: number | null;
    surveyCount: number;
    genderSplit: { female: number; male: number; femalePct: number | null; malePct: number | null; total: number };
    avgVendorAge: number;
    firstTimerCount: number;
    returningCount: number;
    firstTimerPct: number | null;
    returningPct: number | null;
    retentionPct: number | null;
    retentionCount: number;
    retentionTotal: number;
    editionGrowth: { id: string; name: string; surveyCount: number; paidCount: number; walkinCount: number; walkinEstimate: number | null; walkinDisplay: number; firstTimers: number; returning: number }[];
    sectors: { name: string; count: number; pct: number }[];
    businessGrowthPct: number | null;
    totalEmployees: number;
    topBenefit: string;
    topChallenge: string;
    digitalPresencePct: number | null;
    onlineSalesPct: number | null;
  }

  const [overviewMetrics, setOverviewMetrics] = useState<OverviewMetrics | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);

  const fetchOverviewMetrics = useCallback(async () => {
    const supabase = createClient();
    if (!supabase) return;
    setOverviewLoading(true);

    try {
      const edId = activeEdition?.id;
      const regionId = activeRegion?.id;

      if (!regionId) {
        setOverviewMetrics(null);
        setOverviewLoading(false);
        return;
      }

      let paidQuery;
      let walkinQuery;
      let surveyQuery;

      if (edId) {
        // Filter to payment_status='paid' so the count only reflects genuinely paid vendors
        // (this includes both form-registered and CSV-imported vendors equally)
        paidQuery = supabase.from('vendor_registrations').select('*', { count: 'exact', head: true }).eq('market_day_id', edId).eq('payment_status', 'paid');
        walkinQuery = supabase.from('walkins').select('*', { count: 'exact', head: true }).eq('market_day_id', edId);
        surveyQuery = supabase.from('survey_responses').select('*', { count: 'exact', head: true }).eq('context_id', edId);
      } else {
        paidQuery = supabase.from('vendor_registrations').select('*, market_days!inner(region_id)', { count: 'exact', head: true }).eq('market_days.region_id', regionId).eq('payment_status', 'paid');
        walkinQuery = supabase.from('walkins').select('*, market_days!inner(region_id)', { count: 'exact', head: true }).eq('market_days.region_id', regionId);
        surveyQuery = supabase.from('survey_responses').select('*, market_days!inner(region_id)', { count: 'exact', head: true }).eq('market_days.region_id', regionId);
      }

      const [paidRes, walkinRes, surveyRes] = await Promise.all([
        paidQuery, walkinQuery, surveyQuery,
      ]);

      const paidCount = paidRes.count ?? 0;

      // ── Registered vs Not-Yet-Registered split ─────────────────────────────
      // "Registered" = paid vendor who also has a survey_response for this edition
      // (completed the form). "Pending" = paid vendor with no survey_response yet.
      let paidRegisteredCount = 0;
      let paidPendingCount = 0;
      if (edId) {
        const [regData, srData] = await Promise.all([
          supabase
            .from('vendor_registrations')
            .select('vendor_id')
            .eq('market_day_id', edId)
            .eq('payment_status', 'paid'),
          supabase
            .from('survey_responses')
            .select('vendor_id')
            .eq('context_id', edId),
        ]);
        const surveyVendorSet = new Set(
          (srData.data || []).map((r: any) => r.vendor_id).filter(Boolean)
        );
        const paidVendorIds = (regData.data || []).map((r: any) => r.vendor_id).filter(Boolean);
        paidRegisteredCount = paidVendorIds.filter((id: string) => surveyVendorSet.has(id)).length;
        paidPendingCount = paidVendorIds.length - paidRegisteredCount;
      }
      const walkinCount = walkinRes.count ?? 0;
      const surveyCount = surveyRes.count ?? 0;

      // Manual estimated total attendance for the active edition (independent of
      // the individually-logged walk-in records above).
      let walkinEstimateTotal: number | null = null;
      if (edId) {
        const { data: estData } = await supabase
          .from('walkin_estimates')
          .select('estimated_total')
          .eq('market_day_id', edId)
          .maybeSingle();
        walkinEstimateTotal = estData?.estimated_total ?? null;
      }

      let surveyAnswers: any[] = [];
      let genderFemale = 0;
      let genderMale = 0;
      let avgVendorAge = 0;
      let firstTimerCount = 0;
      let returningCount = 0;
      const categoryCounts: Record<string, number> = {};
      let positiveGrowthCount = 0;
      let growthTotal = 0;
      let totalEmployees = 0;
      const benefitCounts: Record<string, number> = {};
      const challengeCounts: Record<string, number> = {};
      let hasSocial = 0;
      let socialTotal = 0;
      let hasOnline = 0;
      let onlineTotal = 0;

      if (edId || regionId) {
        let responsesQuery = supabase
          .from('survey_responses')
          .select(`
            id,
            survey_answers (
              answer,
              survey_questions!inner ( csv_column )
            )
          `);

        if (edId) {
          responsesQuery = responsesQuery.eq('context_id', edId);
        } else {
          responsesQuery = responsesQuery.eq('context_id.market_days.region_id', regionId);
        }

        const { data: responsesWithAnswers } = await responsesQuery;

        const rows = responsesWithAnswers || [];

        if (overviewGender !== 'all') {
          const genderFilteredRows = rows.filter((sr: any) => {
            const ga = (sr.survey_answers || []).find((a: any) =>
              isGenderColumn(a.survey_questions?.csv_column) && isGenderValue(a.answer, overviewGender));
            return !!ga;
          });
          surveyAnswers = genderFilteredRows;
        } else {
          surveyAnswers = rows;
        }

        const allFlat = surveyAnswers.flatMap((sr: any) => sr.survey_answers || []);

        const genderAnswers = allFlat.filter((a: any) => isGenderColumn(a.survey_questions?.csv_column));
        // Use normalizeGender for case-insensitive matching — handles 'Male', 'MALE', 'male', 'M', etc.
        genderFemale = genderAnswers.filter((a: any) => isGenderValue(a.answer, 'Female')).length;
        genderMale = genderAnswers.filter((a: any) => isGenderValue(a.answer, 'Male')).length;

        const ageAnswers = allFlat.filter((a: any) => a.survey_questions?.csv_column === 'age');
        const validAges = ageAnswers.map((a: any) => parseInt(a.answer)).filter((n: number) => !isNaN(n) && n > 0 && n < 100);
        avgVendorAge = validAges.length > 0 ? Math.round(validAges.reduce((s: number, n: number) => s + n, 0) / validAges.length) : 0;

        // New vs Returning: uses BOTH first_time_at_quonnect AND attended_last_quonnect signals.
        // Vendor is a first-timer if: first_time_at_quonnect = 'Yes'
        // Vendor is returning if: first_time_at_quonnect = 'No' OR attended_last_quonnect = 'Yes'
        // Iterate by survey_response (row) so we build a complete per-vendor answerMap.
        const retentionAnswersBySr: Map<string, Record<string, string>> = new globalThis.Map();
        surveyAnswers.forEach((sr: any) => {
          const srId = sr.id;
          if (!srId) return;
          const amForSr: Record<string, string> = {};
          (sr.survey_answers || []).forEach((a: any) => {
            const col = a.survey_questions?.csv_column;
            if (col && (isFirstTimerColumn(col) || isAttendedLastColumn(col))) {
              amForSr[col] = a.answer;
            }
          });
          if (Object.keys(amForSr).length > 0) {
            retentionAnswersBySr.set(srId, amForSr);
          }
        });

        firstTimerCount = 0;
        returningCount = 0;
        for (const answerMap of retentionAnswersBySr.values()) {
          if (isFirstTimer(answerMap) === true) firstTimerCount++;
          else if (isReturning(answerMap) === true) returningCount++;
        }


        allFlat.filter((a: any) => a.survey_questions?.csv_column === 'business_category').forEach((a: any) => {
          if (a.answer) categoryCounts[a.answer] = (categoryCounts[a.answer] || 0) + 1;
        });

        const growthAnswers = allFlat.filter((a: any) => a.survey_questions?.csv_column === 'business_growth');
        growthTotal = growthAnswers.length;
        positiveGrowthCount = growthAnswers.filter((a: any) =>
          ['Improved', 'Moderate', 'Stable'].includes(a.answer)).length;

        totalEmployees = allFlat
          .filter((a: any) => a.survey_questions?.csv_column === 'number_of_employees')
          .map((a: any) => {
            const val = a.answer?.trim();
            if (!val) return 0;
            if (val.includes('-')) return parseInt(val.split('-')[0]) || 0;
            const num = parseInt(val);
            if (!isNaN(num) && num >= 0 && num < 1000) return num;
            const flt = parseFloat(val);
            if (!isNaN(flt) && flt >= 0 && flt < 1000) return Math.round(flt);
            return 0;
          })
          .reduce((s: number, n: number) => s + n, 0);

        const employeeSample = allFlat
          .filter((a: any) => a.survey_questions?.csv_column === 'number_of_employees')
          .slice(0, 10)
          .map((a: any) => a.answer);

        allFlat.filter((a: any) => a.survey_questions?.csv_column === 'quonnect_benefits').forEach((a: any) => {
          if (a.answer) benefitCounts[a.answer] = (benefitCounts[a.answer] || 0) + 1;
        });

        allFlat.filter((a: any) => a.survey_questions?.csv_column === 'main_challenges').forEach((a: any) => {
          if (a.answer) challengeCounts[a.answer] = (challengeCounts[a.answer] || 0) + 1;
        });

        const socialAnswers = allFlat.filter((a: any) => a.survey_questions?.csv_column === 'active_social_media');
        socialTotal = socialAnswers.length;
        hasSocial = socialAnswers.filter((a: any) => a.answer?.toLowerCase() === 'yes').length;

        const onlineAnswers = allFlat.filter((a: any) => a.survey_questions?.csv_column === 'online_sales');
        onlineTotal = onlineAnswers.length;
        hasOnline = onlineAnswers.filter((a: any) =>
          a.answer?.toLowerCase() === 'yes' || a.answer?.toLowerCase() === 'planning to').length;
      }

      const genderTotal = genderFemale + genderMale;
      const femalePct: number | null = genderTotal > 0 ? Math.round((genderFemale / genderTotal) * 100) : null;
      const malePct: number | null = genderTotal > 0 ? Math.round((genderMale / genderTotal) * 100) : null;

      const ftTotal = firstTimerCount + returningCount;
      const firstTimerPct: number | null = ftTotal > 0 ? Math.round((firstTimerCount / ftTotal) * 100) : null;
      const returningPct: number | null = ftTotal > 0 ? Math.round((returningCount / ftTotal) * 100) : null;

      const businessGrowthPct: number | null = growthTotal > 0 ? Math.round((positiveGrowthCount / growthTotal) * 100) : null;
      const digitalPresencePct: number | null = socialTotal > 0 ? Math.round((hasSocial / socialTotal) * 100) : null;
      const onlineSalesPct: number | null = onlineTotal > 0 ? Math.round((hasOnline / onlineTotal) * 100) : null;

      const categoryTotal = Object.values(categoryCounts).reduce((s, c) => s + c, 0);
      const sortedCategories = Object.entries(categoryCounts)
        .sort((a, b) => b[1] - a[1])
        .map(([name, count]) => ({ name, count, pct: categoryTotal > 0 ? Math.round((count / categoryTotal) * 100) : 0 }));

      const topBenefit = Object.entries(benefitCounts).length > 0
        ? Object.entries(benefitCounts).sort((a, b) => b[1] - a[1])[0][0]
        : 'No data for this edition';
      const topChallenge = Object.entries(challengeCounts).length > 0
        ? Object.entries(challengeCounts).sort((a, b) => b[1] - a[1])[0][0]
        : 'No data for this edition';

      let editionGrowth: OverviewMetrics['editionGrowth'] = [];
      let retentionPct: number | null = null;
      let retentionCount = 0;
      let retentionTotal = 0;

      if (activeRegion?.id) {
        const { data: editionsData } = await supabase
          .from('market_days')
          .select('id, name, event_date')
          .eq('region_id', activeRegion.id)
          .order('event_date');

        if (editionsData && editionsData.length > 0) {
          const realEditions = editionsData.filter((ed: any) => !isTestEdition(ed));
          const growthPromises = realEditions.map(async (ed: any) => {
            const [edPaid, edWalk, edSurv, edEst] = await Promise.all([
              supabase.from('vendor_registrations').select('*', { count: 'exact', head: true }).eq('market_day_id', ed.id),
              supabase.from('walkins').select('*', { count: 'exact', head: true }).eq('market_day_id', ed.id),
              supabase.from('survey_responses').select('*', { count: 'exact', head: true }).eq('context_id', ed.id),
              supabase.from('walkin_estimates').select('estimated_total').eq('market_day_id', ed.id).maybeSingle(),
            ]);

            let edFirst = 0;
            let edReturn = 0;
            const { data: edResponses } = await supabase
              .from('survey_responses')
              .select(`
                survey_answers (answer, survey_questions!inner (csv_column))
              `)
              .eq('context_id', ed.id);
            if (edResponses) {
              const flat = edResponses.flatMap((sr: any) => sr.survey_answers || []);
              const ftAns = flat.filter((a: any) => isFirstTimerColumn(a.survey_questions?.csv_column));
              for (const a of ftAns) {
                const am = { [a.survey_questions?.csv_column || '']: a.answer };
                if (isFirstTimer(am) === true) edFirst++;
                else if (isReturning(am) === true) edReturn++;
              }
            }

            const edWalkinEstimate = edEst?.data?.estimated_total ?? null;
            return {
              id: ed.id, name: ed.name,
              surveyCount: edSurv.count ?? 0,
              paidCount: edPaid.count ?? 0,
              walkinCount: edWalk.count ?? 0,
              walkinEstimate: edWalkinEstimate,
              walkinDisplay: edWalkinEstimate ?? (edWalk.count ?? 0),
              firstTimers: edFirst, returning: edReturn,
            };
          });

          const allGrowth = await Promise.all(growthPromises);
          // W5 FIX: Include all editions including those with 0 data so newly created
          // editions appear in the chart immediately (as 0 bars) rather than being
          // invisible until the first import.
          editionGrowth = allGrowth;
        }
      }

      if (edId || regionId) {
        let retentionQuery = supabase
          .from('survey_responses')
          .select(`
            id,
            survey_answers(
              answer,
              survey_questions!inner(csv_column)
            )
          `);

        if (edId) {
          retentionQuery = retentionQuery.eq('context_id', edId);
        } else {
          retentionQuery = retentionQuery.eq('context_id.market_days.region_id', regionId);
        }

        const { data: retentionResponses } = await retentionQuery;

        const retentionRows = retentionResponses || [];
        retentionTotal = retentionRows.length;

        retentionCount = retentionRows.filter((sr: any) => {
          const answers = sr.survey_answers ?? [];
          const answerMap: Record<string, string> = {};
          answers.forEach((a: any) => {
            if (a.survey_questions?.csv_column) answerMap[a.survey_questions.csv_column] = a.answer;
          });

          // Retention rule (from REGION_SCOPE.md and user spec):
          // A vendor is retained if they are confirmed to have attended a PREVIOUS edition.
          // We check:
          //   1. attended_last_quonnect = 'Yes'  (explicit answer about last edition)
          //   2. isReturning() = true             (catches first_time_at_quonnect = 'No' AND
          //                                        times_attended >= 2 as additional signals)
          //
          // We do NOT require attendedRegion() match — all data in this edition already belongs
          // to this region (edition is scoped to the active region). Requiring the vendor to
          // ALSO select the region name in a separate field was double-filtering that caused
          // retention to always read 0% when regions_attended wasn't filled.
          return attendedLastEdition(answerMap) === true || isReturning(answerMap) === true;
        }).length;

        retentionPct = retentionTotal > 0 ? Math.round((retentionCount / retentionTotal) * 100) : null;
      }

      setOverviewMetrics({
        paidVendorCount: paidCount,
        paidRegisteredCount,
        paidPendingCount,
        walkinCount,
        walkinEstimateTotal,
        surveyCount,
        genderSplit: { female: genderFemale, male: genderMale, femalePct, malePct, total: genderTotal },
        avgVendorAge,
        firstTimerCount,
        returningCount,
        firstTimerPct,
        returningPct,
        retentionPct,
        retentionCount,
        retentionTotal,
        editionGrowth,
        sectors: sortedCategories,
        businessGrowthPct,
        totalEmployees,
        topBenefit,
        topChallenge,
        digitalPresencePct,
        onlineSalesPct,
      });

      setOverviewCounts({ paidVendors: paidCount, walkins: walkinCount, surveyResponses: surveyCount });
    } catch (err: any) {
    } finally {
      setOverviewLoading(false);
    }
  }, [overviewGender, activeRegion, activeEdition]);

  const fetchVendors = async () => {
    try {
      const supabase = createClient();
      if (!supabase) {
        setError("Supabase client not initialized.");
        setLoadingVendors(false);
        return;
      }

      if (!activeRegion?.id) {
        setVendors([]);
        setRunningCount(0);
        setLoadingVendors(false);
        return;
      }


      let surveyQuery = supabase
        .from('survey_responses')
        .select(`
          vendor_id,
          survey_answers (
            answer,
            survey_questions (
              csv_column
            )
          ),
          market_days!inner (
            region_id
          )
        `)
        .eq('market_days.region_id', activeRegion.id);

      if (activeEdition) {
        surveyQuery = surveyQuery.eq('context_id', activeEdition.id);
      }

      const { data: surveyData, error: surveyError } = await surveyQuery;

      if (surveyError) {
        throw surveyError;
      }

      const surveyVendorIds = new Set<string>();
      const vendorAnswersMap = new globalThis.Map<string, Record<string, string>>();

      (surveyData || []).forEach((row: any) => {
        if (row.vendor_id) {
          surveyVendorIds.add(row.vendor_id);
          if (!vendorAnswersMap.has(row.vendor_id)) {
            vendorAnswersMap.set(row.vendor_id, {});
          }
          const answerMap = vendorAnswersMap.get(row.vendor_id)!;
          if (row.survey_answers && Array.isArray(row.survey_answers)) {
            row.survey_answers.forEach((a: any) => {
              const csvColumn = a.survey_questions?.csv_column;
              if (csvColumn && a.answer !== undefined && a.answer !== null) {
                answerMap[csvColumn] = a.answer;
              }
            });
          }
        }
      });

      // System-wide survey presence (not just the active edition) so every
      // vendor with survey data on file is ticked in the directory.
      const {
        ids: allSurveyVendorIds,
        counts: surveyResponseCounts,
        lastSeen: lastSeenByVendor,
      } = await fetchAllSurveyVendorIds(supabase);

      let paidVendorIds = new Set<string>();
      const paidAmountMap = new globalThis.Map<string, string>();
      if (activeEdition?.id) {
        const { data: paidData } = await supabase
          .from('vendor_registrations')
          .select('vendor_id, amount_paid')
          .eq('market_day_id', activeEdition.id)
          .neq('payment_status', 'voided');
        (paidData || []).forEach((r: any) => {
          paidVendorIds.add(r.vendor_id);
          paidAmountMap.set(r.vendor_id, String(r.amount_paid || '0'));
        });
      }

      // Fetch marketing-power ratings for active edition and cross-edition averages
      const ratingsMap: Record<string, { rating: number | null; note: string | null; avgRating: number | null; ratedEditionsCount: number }> = {};
      if (activeEdition?.id) {
        try {
          const [edRatingsRes, allRatingsRes] = await Promise.all([
            supabase
              .from('vendor_ratings')
              .select('vendor_id, rating, note, edition_id')
              .eq('edition_id', activeEdition.id),
            supabase
              .from('vendor_ratings')
              .select('vendor_id, rating')
              .not('rating', 'is', null),
          ]);

          const sumMap = new globalThis.Map<string, { sum: number; count: number }>();
          (allRatingsRes.data || []).forEach((r: any) => {
            if (r.rating !== null && r.rating !== undefined) {
              const cur = sumMap.get(r.vendor_id) || { sum: 0, count: 0 };
              cur.sum += Number(r.rating);
              cur.count += 1;
              sumMap.set(r.vendor_id, cur);
            }
          });

          (edRatingsRes.data || []).forEach((r: any) => {
            const sm = sumMap.get(r.vendor_id);
            const avg = sm && sm.count > 0 ? Math.round((sm.sum / sm.count) * 10) / 10 : (r.rating !== null ? Number(r.rating) : null);
            ratingsMap[r.vendor_id] = {
              rating: r.rating !== null ? Number(r.rating) : null,
              note: r.note || null,
              avgRating: avg,
              ratedEditionsCount: sm?.count || (r.rating !== null ? 1 : 0),
            };
          });
        } catch {
          // Pre-migration fallback: table not present yet
        }
      }

      // Fetch the automatic edition average (mean of all weekly scores) per vendor
      const editionAvgMap = new globalThis.Map<string, { avg: number | null; weeks: number }>();
      if (activeEdition?.id) {
        try {
          const { data: avgRows } = await supabase
            .from('vendor_weekly_ratings_summary')
            .select('vendor_id, avg_weekly_rating, weeks_rated')
            .eq('edition_id', activeEdition.id);

          (avgRows || []).forEach((row: any) => {
            editionAvgMap.set(row.vendor_id, {
              avg: row.avg_weekly_rating !== null ? Number(row.avg_weekly_rating) : null,
              weeks: Number(row.weeks_rated || 0),
            });
          });
        } catch {
          // Pre-migration fallback: weekly ratings table not present yet
        }
      }

      const allVendorIds = [...new globalThis.Set([...surveyVendorIds, ...paidVendorIds])];

      // Paid registrations also count as activity for "Last Seen". Compare by
      // registration time and keep the newest edition name per vendor.
      if (allVendorIds.length > 0) {
        const { data: registrationActivity } = await supabase
          .from('vendor_registrations')
          .select('vendor_id, created_at, payment_status, market_days ( name )')
          .in('vendor_id', allVendorIds)
          .neq('payment_status', 'voided');

        (registrationActivity || []).forEach((row: any) => {
          if (!row.vendor_id) return;
          const marketDay = Array.isArray(row.market_days) ? row.market_days[0] : row.market_days;
          const at = row.created_at || '';
          const current = lastSeenByVendor.get(row.vendor_id);
          if (marketDay?.name && at && (!current || at > current.at)) {
            lastSeenByVendor.set(row.vendor_id, { at, editionName: marketDay.name });
          }
        });
      }

      // Displayed vendors whose only survey data is from another edition: pull
      // their most recent answers so the directory auto-fills instead of
      // showing blanks. Current-edition answers always win.
      const vendorsNeedingHistoricalAnswers = allVendorIds.filter(
        (id) => allSurveyVendorIds.has(id) && !vendorAnswersMap.has(id)
      );
      if (vendorsNeedingHistoricalAnswers.length > 0) {
        const { data: historicalRows } = await supabase
          .from('survey_responses')
          .select(`
            vendor_id,
            submitted_at,
            survey_answers (
              answer,
              survey_questions (
                csv_column
              )
            )
          `)
          .in('vendor_id', vendorsNeedingHistoricalAnswers)
          .order('submitted_at', { ascending: false });

        (historicalRows || []).forEach((row: any) => {
          if (!row.vendor_id || vendorAnswersMap.has(row.vendor_id)) return;
          const answerMap: Record<string, string> = {};
          (row.survey_answers || []).forEach((a: any) => {
            const csvColumn = a.survey_questions?.csv_column;
            if (csvColumn && a.answer !== undefined && a.answer !== null) {
              answerMap[csvColumn] = a.answer;
            }
          });
          vendorAnswersMap.set(row.vendor_id, answerMap);
        });
      }

      if (allVendorIds.length === 0) {
        setVendors([]);
        setRunningCount(0);
        setError(null);
        return;
      }

      const { data: vendorData, error: vendorError } = await supabase
        .from('vendors')
        .select('*')
        .in('id', allVendorIds);

      if (vendorError) {
        throw vendorError;
      }

      const mappedVendors = (vendorData || []).map((v: any) => {
        const answerMap = vendorAnswersMap.get(v.id) || {};

        const registrationType: 'survey' | 'paid' | 'both' | 'unknown' =
          surveyVendorIds.has(v.id) && paidVendorIds.has(v.id) ? 'both' :
            paidVendorIds.has(v.id) ? 'paid' :
              surveyVendorIds.has(v.id) ? 'survey' : 'unknown';

        const rInfo = ratingsMap[v.id] || { rating: null, note: null, avgRating: null, ratedEditionsCount: 0 };
        const editionAvg = editionAvgMap.get(v.id) || { avg: null, weeks: 0 };

        return {
          id: v.id,
          name: v.contact_name || answerMap['full_name'] || answerMap['contact_name'] || 'Unknown',
          phone: v.phone || answerMap['phone_number'] || answerMap['phone'] || '',
          businessName: v.business_name || answerMap['business_name'] || '',
          gender: resolveGender(answerMap),
          status: isFirstTimer(answerMap) === true ? ('new' as const)
            : getAttendanceCount(answerMap) >= 3 ? ('loyal' as const)
              : isReturning(answerMap) === true ? ('active' as const)
                : v.is_active ? ('active' as const) : ('new' as const),
          region: activeRegion.name,
          attendanceCount: getAttendanceCount(answerMap),
          lastSeen: lastSeenByVendor.get(v.id)?.editionName || '—',
          age: answerMap['age'] ? parseInt(answerMap['age'], 10) : 0,
          employeeCount: answerMap['employee_count'] || answerMap['employees'] || '',
          newHiresThisYear: answerMap['new_hires_this_year'] || answerMap['new_hires'] || '',
          businessType: v.category || answerMap['business_category'] || answerMap['category'] || 'Fashion',
          sellsOwnProducts: answerMap['sells_own_products'] || 'No',
          exportReady: answerMap['export_ready'] || 'No',
          impactRating: answerMap['impact_rating'] ? Number(answerMap['impact_rating']) : 0,
          businessGrowthNarrative: answerMap['business_growth_narrative'] || answerMap['business_growth'] || '',
          dob: answerMap['date_of_birth'] || answerMap['dob'] || v.dob || '',
          amountPaid: paidAmountMap.get(v.id) || '0',
          email: v.email || answerMap['email'] || answerMap['email_address'] || '',
          registrationType,
          hasSurveyData: allSurveyVendorIds.has(v.id),
          surveyResponseCount: surveyResponseCounts.get(v.id) || 0,
          rating: rInfo.rating,
          ratingNote: rInfo.note,
          avgRating: rInfo.avgRating,
          ratedEditionsCount: rInfo.ratedEditionsCount,
          editionAvgRating: editionAvg.avg,
          editionWeeksRated: editionAvg.weeks,
        };
      });

      setVendors(mappedVendors);
      setRunningCount(mappedVendors.length);
      setError(null);

      const rtCounts = {
        all: mappedVendors.length,
        survey: mappedVendors.filter((v: any) => v.registrationType === 'survey').length,
        paid: mappedVendors.filter((v: any) => v.registrationType === 'paid').length,
        both: mappedVendors.filter((v: any) => v.registrationType === 'both').length,
        unknown: mappedVendors.filter((v: any) => v.registrationType === 'unknown').length
      };
    } catch (err: any) {
      setVendors([]);
      setError(err.message || String(err));
    } finally {
      setLoadingVendors(false);
    }
  };

  const fetchWalkins = async () => {
    try {
      const supabase = createClient();
      if (!supabase) return;

      if (!activeRegion) {
        setWalkins([]);
        setRunningWalkins(0);
        return;
      }

      let query = supabase
        .from('walkins')
        .select(`
          *,
          market_days!inner (
            region_id
          )
        `)
        .eq('market_days.region_id', activeRegion.id);

      if (activeEdition) {
        query = query.eq('market_day_id', activeEdition.id);
      }

      const { data, error } = await query;

      if (error) throw error;

      const mappedWalkins = (data || []).map((w: any) => {
        return {
          id: w.id,
          full_name: w.full_name || 'Anonymous Visitor',
          phone: w.phone || '',
          email: w.email || '',
          business_type: w.business_type || '',
          age: w.age || 0,
          date: w.recorded_at ? new Date(w.recorded_at).toISOString().slice(0, 16).replace('T', ' ') : '',
          region: activeRegion.name,
          editionId: w.market_day_id || ''
        };
      });

      setWalkins(mappedWalkins);
      setRunningWalkins(mappedWalkins.length);
    } catch (err: any) {
      setWalkins([]);
    }
  };

  const fetchPaidVendors = async (silent = false) => {
    const requestId = ++paidVendorsFetchSeqRef.current;
    const isLatest = () => requestId === paidVendorsFetchSeqRef.current;

    try {
      const supabase = createClient();
      if (!supabase || !activeEdition?.id) {
        if (!isLatest()) return;
        setPaidVendors([]);
        setPaidVendorCounts({ paid: 0, unpaid: 0, revenue: 0 });
        setLoadingPaidVendors(false);
        return;
      }

      // Silent refreshes (e.g. realtime echo after a gate-entry mark) reconcile the
      // data in the background without swapping the table for a loading spinner.
      if (!silent) setLoadingPaidVendors(true);

      // Fetch all vendor_registrations for this edition (all statuses so paid/unpaid cards work)
      let regRows: any[] = [];
      try {
        const [regResult, srResult, ticketResult] = await Promise.all([
          supabase
            .from('vendor_registrations')
            .select(`
              id,
              payment_status,
              amount_paid,
              fee_source,
              stall_number,
              notes,
              check_in_time,
              created_at,
              tables,
              vendors (
                id,
                business_name,
                contact_name,
                phone,
                email,
                category
              )
            `)
            .eq('market_day_id', activeEdition.id)
            .order('created_at', { ascending: false })
            .order('id', { ascending: true }),
          supabase
            .from('survey_responses')
            .select('vendor_id')
            .eq('context_id', activeEdition.id),
          // Per-day tickets load in the same wave as registrations, so a new
          // vendor's passes appear immediately instead of after a second trip.
          supabase
            .from('vendor_tickets')
            .select('*, edition_days(id, day_number, event_date, label)')
            .eq('edition_id', activeEdition.id),
        ]);

        if (regResult.error) {
          // Schema may be missing optional columns until their migrations are
          // applied (this DB has no fee_source yet). Try with `tables`, then
          // degrade to a select without it so the list still loads pre-migration.
          let fallbackReg: any = await supabase
            .from('vendor_registrations')
            .select(`
              id,
              payment_status,
              amount_paid,
              stall_number,
              notes,
              check_in_time,
              created_at,
              tables,
              vendors (
                id,
                business_name,
                contact_name,
                phone,
                email,
                category
              )
            `)
            .eq('market_day_id', activeEdition.id)
            .order('created_at', { ascending: false })
            .order('id', { ascending: true });

          if (fallbackReg.error) {
            fallbackReg = await supabase
              .from('vendor_registrations')
              .select(`
                id,
                payment_status,
                amount_paid,
                stall_number,
                notes,
                check_in_time,
                created_at,
                vendors (
                  id,
                  business_name,
                  contact_name,
                  phone,
                  email,
                  category
                )
              `)
              .eq('market_day_id', activeEdition.id)
              .order('created_at', { ascending: false })
              .order('id', { ascending: true });
          }

          if (fallbackReg.error) throw fallbackReg.error;
          regRows = fallbackReg.data || [];
        } else {
          regRows = regResult.data || [];
        }

        // Voided registrations keep their ticket numbers for accountability but
        // must not appear in the working paid-vendor list or its counters.
        regRows = regRows.filter((r: any) => r.payment_status !== 'voided');

        // Build a set of vendor IDs that have submitted a survey response ("Registered")
        const surveyVendorSet = new Set(
          (srResult?.data || []).map((r: any) => r.vendor_id).filter(Boolean)
        );

        // Per-day tickets (multi-day editions). Missing table/columns before the
        // migration simply means no ticket rows and the legacy UI is unchanged.
        const ticketsByRegistration = new globalThis.Map<string, any[]>();
        for (const ticket of ticketResult?.data || []) {
          const list = ticketsByRegistration.get(ticket.registration_id) || [];
          list.push(ticket);
          ticketsByRegistration.set(ticket.registration_id, list);
        }

        const registrations = regRows.map((r: any) => {
          const ticketNumber = normalizeTicketCode(r.ticket_number || r.stall_number || r.notes?.match(/Ticket #(\d+)/)?.[1]) || '';
          const overlay = entryOverlayRef.current;
          const ticketOverlay = ticketEntryOverlayRef.current;
          const registrationTables = normalizeTables(r.tables);
          const tickets = [...(ticketsByRegistration.get(r.id) || [])]
            .sort(
              (a: any, b: any) =>
                (a.edition_days?.day_number || 0) - (b.edition_days?.day_number || 0)
            )
            .map((t: any) => {
              // A mark the operator just tapped wins over server data until the
              // write lands. Once the server agrees, drop the overlay.
              const withTables = {
                ...t,
                // Pre-migration day tickets have no `tables`; inherit the old
                // registration count so existing editions keep printing.
                tables: t.tables == null ? registrationTables : normalizeTables(t.tables),
              };
              if (!ticketOverlay.has(t.id)) return withTables;
              const desired = ticketOverlay.get(t.id) ?? null;
              if ((t.check_in_time ?? null) === desired) {
                ticketOverlay.delete(t.id);
                return withTables;
              }
              return { ...withTables, check_in_time: desired };
            });
          const ticketCheckIn = tickets.find((t: any) => t.check_in_time)?.check_in_time || null;
          return {
            id: r.id,
            vendor_id: r.vendors?.id || '',
            payment_status: r.payment_status,
            amount_paid: r.amount_paid,
            fee_source: r.fee_source || 'standard',
            stall_number: r.stall_number || '',
            notes: r.notes || '',
            ticket_number: ticketNumber,
            tickets,
            check_in_time: overlay.has(r.id) ? overlay.get(r.id) ?? null : (r.check_in_time || ticketCheckIn),
            created_at: r.created_at,
            tables: registrationTables,
            business_name: r.vendors?.business_name || '',
            contact_name: r.vendors?.contact_name || '',
            phone: r.vendors?.phone || '',
            email: r.vendors?.email || '',
            category: r.vendors?.category || '',
            // Registered = completed registration via a paid vendor link form (auto-assigned a
            // ticket) OR submitted a survey response. CSV-imported rows have neither until the
            // vendor completes the form, so they stay in "Not Yet Registered".
            hasFormData: surveyVendorSet.has(r.vendors?.id || '') || !!ticketNumber || tickets.length > 0,
          };
        });

        const paid = registrations.filter(r => r.payment_status === 'paid').length;
        const unpaid = registrations.filter(r => r.payment_status !== 'paid').length;
        const revenue = registrations.reduce((sum: number, r: any) => sum + (Number(r.amount_paid) || 0), 0);

        if (!isLatest()) return;
        setPaidVendors(registrations);
        setPaidVendorCounts({ paid, unpaid, revenue });
        setLoadingPaidVendors(false);
      } catch (innerErr: any) {
        throw innerErr;
      }
    } catch (err: any) {
      // A transient refresh failure must not blank a list the gate team is
      // working through. Only the initial load falls back to an empty state.
      if (!isLatest()) return;
      if (!silent) {
        setPaidVendors([]);
        setPaidVendorCounts({ paid: 0, unpaid: 0, revenue: 0 });
      }
      setLoadingPaidVendors(false);
    }
  };

  const handleDeleteVendor = async (vendor: { id: string; name: string }) => {
    const label = vendor.name || vendor.id;
    const supabase = createClient();
    if (!supabase) return;
    try {
      // Paid registrations are never hard-deleted: deleting them removes their
      // ticket rows and leaves permanent gaps in the ticket sequence. Offer the
      // same "skip" (void) action used on the Paid Vendors list instead.
      const { data: blockingRegs, error: regError } = await supabase
        .from('vendor_registrations')
        .select('id, payment_status, market_day_id')
        .eq('vendor_id', vendor.id)
        .in('payment_status', ['paid', 'voided']);
      if (regError) throw regError;

      if ((blockingRegs || []).length > 0) {
        const activePaidRegs = activeEdition?.id
          ? (blockingRegs || []).filter(
              (r: any) => r.payment_status === 'paid' && r.market_day_id === activeEdition.id
            )
          : (blockingRegs || []).filter((r: any) => r.payment_status === 'paid');

        if (activePaidRegs.length === 0) {
          window.alert(
            `"${label}" has paid or skipped registration history. Deleting the vendor would erase their ticket accountability, so it is blocked. Skip them from the Paid Vendors list for the relevant edition instead.`
          );
          return;
        }

        const editionLabel = activeEdition?.name || 'this edition';
        const reason = window.prompt(
          `"${label}" has a paid registration for ${editionLabel}.\n\nInstead of deleting, skip this vendor? Their ticket numbers stay reserved (no gaps), and they are removed from paid lists, stickers and check-in.\n\nEnter a reason (optional):`,
          ''
        );
        // null = cancel. Empty string = deliberate "no reason".
        if (reason === null) return;

        for (const reg of activePaidRegs) {
          const res = await fetch('/api/vendors/registrations/void', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ registration_id: reg.id, reason }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data?.error || 'Failed to skip vendor');
        }

        addToast(`"${label}" skipped for ${editionLabel}. Ticket numbers were kept and logged.`, 'success');
        fetchVendors();
        fetchPaidVendors();
        fetchOverviewCounts();
        fetchOverviewMetrics();
        return;
      }

      if (!window.confirm(`Delete vendor "${label}" and all their associated records (registrations and survey responses)? This cannot be undone.`)) return;
      const { data: responses } = await supabase
        .from('survey_responses')
        .select('id')
        .eq('vendor_id', vendor.id);
      const responseIds = (responses || []).map((r: any) => r.id);
      if (responseIds.length > 0) {
        await supabase.from('survey_answers').delete().in('response_id', responseIds);
      }
      await supabase.from('survey_responses').delete().eq('vendor_id', vendor.id);
      await supabase.from('vendor_registrations').delete().eq('vendor_id', vendor.id);
      await supabase.from('vendors').delete().eq('id', vendor.id);
      fetchVendors();
      fetchPaidVendors();
      fetchOverviewCounts();
      fetchOverviewMetrics();
    } catch (err: any) {
      window.alert(`Failed to delete vendor: ${err?.message || err}`);
    }
  };

  const openSurveyForVendor = (vendorId: string) => {
    // Phase 1 rollout: survey-writing tools are limited to super admins.
    if (role !== 'super_admin') {
      addToast('Survey data entry is currently limited to super admins.', 'error');
      return;
    }

    const vendor = vendors.find((v) => v.id === vendorId);
    if (!vendor) return;
    if (!activeEdition) {
      addToast('Select an event edition before adding survey data.', 'error');
      return;
    }

    // Reuse the field-data collection modal from the paid vendors flow. It
    // looks up the vendor's current/prior survey answers by vendor_id and
    // pre-fills the form, so a vendor with existing data only reviews it.
    setSelectedSurveyVendor({
      id: vendor.id,
      vendor_id: vendor.id,
      payment_status: 'unpaid',
      amount_paid: Number(vendor.amountPaid || 0),
      created_at: new Date().toISOString(),
      business_name: vendor.businessName || '',
      contact_name: vendor.name || '',
      phone: vendor.phone || '',
      email: vendor.email || '',
      category: vendor.businessType || '',
    });
    setIsDetailOpen(false);
    setIsSurveyCollectionModalOpen(true);
  };

  const handleDeleteWalkin = async (id: string) => {
    if (!window.confirm('Delete this walk-in record? This cannot be undone.')) return;
    const supabase = createClient();
    if (!supabase) return;
    try {
      await supabase.from('walkins').delete().eq('id', id);
      fetchWalkins();
      fetchOverviewCounts();
    } catch (err: any) {
      window.alert(`Failed to delete walk-in: ${err?.message || err}`);
    }
  };

  const handleVoidPaidVendor = async (pv: { id: string; business_name?: string; contact_name?: string }) => {
    const label = pv.business_name || pv.contact_name || pv.id;
    const reason = window.prompt(
      `Skip vendor "${label}" for this edition?\n\nThey disappear from paid lists, stickers and check-in. Their ticket numbers stay reserved and an audit record is kept. Enter a reason (optional):`,
      ''
    );
    // null = cancel. An empty string is a deliberate "no reason".
    if (reason === null) return;
    try {
      const res = await fetch('/api/vendors/registrations/void', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ registration_id: pv.id, reason }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Failed to skip vendor');
      addToast(`"${label}" skipped. Ticket numbers were kept and logged.`, 'success');
      fetchPaidVendors();
      fetchOverviewCounts();
      fetchOverviewMetrics();
    } catch (err: any) {
      window.alert(`Failed to skip vendor: ${err?.message || err}`);
    }
  };

  /**
   * Durable delivery for gate-entry marks. The UI updates instantly; this
   * queue persists the write locally, retries through network drops, and
   * replays it after a reload instead of losing the mark.
   */
  const gateEntry = useGateEntryQueue({
    enabled: !authLoading && !!role && role !== 'unassigned',
    onSettled: (id, value) => {
      // Keep the local value briefly after the write lands. A list fetch that
      // started before the commit could otherwise return the old value late and
      // visually un-confirm the vendor. Skip if a newer tap already replaced it.
      window.setTimeout(() => {
        if (entryOverlayRef.current.get(id) === value) {
          entryOverlayRef.current.delete(id);
        }
      }, 8_000);
    },
    onPermanentError: (id, _value, error) => {
      // Permission/validation failures cannot be retried. Drop the optimistic
      // value and reload the true row so the gate team sees reality.
      entryOverlayRef.current.delete(id);
      const message = (error as any)?.message || 'The server rejected this entry';
      addToast(`Entry not saved: ${message}`, 'error');
      void fetchPaidVendors(true);
    },
  });

  /**
   * Toggle gate entry for a vendor. Synchronous by design: the operator gets
   * confirmation immediately and the queue guarantees eventual delivery.
   */
  const handleToggleVendorEntry = (pv: { id: string; business_name?: string; contact_name?: string; ticket_number?: string; check_in_time?: string | null }) => {
    const overlay = entryOverlayRef.current;
    const current = overlay.has(pv.id) ? overlay.get(pv.id) ?? null : pv.check_in_time ?? null;
    const nextCheckIn = current ? null : new Date().toISOString();

    // Optimistic state + overlay so list refreshes cannot revert it mid-flight.
    overlay.set(pv.id, nextCheckIn);
    setPaidVendors(prev => prev.map(p => (p.id === pv.id ? { ...p, check_in_time: nextCheckIn } : p)));
    gateEntry.setEntry(pv.id, nextCheckIn);

    // Subtle tactile confirmation on phones/tablets used at the gate.
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(10);
    }
  };

  /** Re-derive a row's tickets + overall flag from the local ticket overlay. */
  const applyTicketOverlayToVendor = (p: any) => {
    const overlay = ticketEntryOverlayRef.current;
    const tickets = (p.tickets || []).map((t: any) =>
      overlay.has(t.id) ? { ...t, check_in_time: overlay.get(t.id) ?? null } : t
    );
    const ticketCheckIn = tickets.find((t: any) => t.check_in_time)?.check_in_time || null;
    return {
      ...p,
      tickets,
      check_in_time: tickets.length > 0 ? ticketCheckIn : p.check_in_time,
    };
  };

  /**
   * Serialized delivery for per-ticket entry marks. Only the operator's latest
   * intent per ticket is sent, so a slow request cannot land after a newer one
   * and flip the row back (mark → unmark → mark).
   */
  const flushTicketEntry = async (ticketId: string) => {
    if (ticketEntryRunningRef.current.has(ticketId)) return;
    ticketEntryRunningRef.current.add(ticketId);
    setSavingTicketIds((prev) => {
      const next = new globalThis.Set(prev);
      next.add(ticketId);
      return next;
    });

    let lastWritten: string | null | undefined;
    try {
      while (ticketEntryDesiredRef.current.has(ticketId)) {
        const desired = ticketEntryDesiredRef.current.get(ticketId) ?? null;
        ticketEntryDesiredRef.current.delete(ticketId);

        const res = await fetch('/api/vendors/tickets', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'check-in', ticketId, checkIn: !!desired }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data?.error || 'Failed to update entry');
        lastWritten = desired;
      }

      // Reconcile against the authoritative row. The overlay is NOT dropped
      // here: fetchPaidVendors removes it only once the server value actually
      // matches, so a lagging read cannot flash the row back to "Mark Entry".
      await fetchPaidVendors(true);
      window.setTimeout(() => {
        const overlay = ticketEntryOverlayRef.current;
        if (lastWritten !== undefined && overlay.get(ticketId) === lastWritten) {
          overlay.delete(ticketId);
        }
      }, 8_000);
      if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(10);
    } catch (err: any) {
      ticketEntryOverlayRef.current.delete(ticketId);
      ticketEntryDesiredRef.current.delete(ticketId);
      addToast(err?.message || 'Failed to update entry', 'error');
      void fetchPaidVendors(true);
    } finally {
      ticketEntryRunningRef.current.delete(ticketId);
      setSavingTicketIds((prev) => {
        const next = new globalThis.Set(prev);
        next.delete(ticketId);
        return next;
      });
      // A tap that arrived during the final write still needs to be sent.
      if (ticketEntryDesiredRef.current.has(ticketId)) void flushTicketEntry(ticketId);
    }
  };

  /**
   * Per-day gate entry for multi-day editions. Any day's ticket can be marked
   * at any time so gate staff are never blocked if a day's setup runs late or
   * needs a backfill.
   */
  const handleToggleTicketEntry = (registrationId: string, ticket: any) => {
    const overlay = ticketEntryOverlayRef.current;
    const current = overlay.has(ticket.id) ? overlay.get(ticket.id)! : ticket.check_in_time ?? null;
    const desired = current ? null : new Date().toISOString();

    // Optimistic + overlay first: the button flips instantly and stays flipped
    // across any refresh that started before this write.
    overlay.set(ticket.id, desired);
    ticketEntryDesiredRef.current.set(ticket.id, desired);
    setPaidVendors((prev) =>
      prev.map((p) => (p.id === registrationId ? applyTicketOverlayToVendor(p) : p))
    );

    void flushTicketEntry(ticket.id);
  };

  /** Ticket a vendor holds for the gate list's selected day (null on "all days"). */
  const gateTicketFor = (pv: any, dayId: string | 'all') => {
    if (dayId === 'all') return null;
    return (pv.tickets || []).find((t: any) => t.edition_day_id === dayId) || null;
  };

  /** True when the vendor holds a ticket for the selected gate day. */
  const hasGateDayTicket = (pv: any, dayId: string | 'all') => {
    if (dayId === 'all') return true;
    const tickets = pv.tickets || [];
    // Vendors with no per-day tickets at all (legacy rows) must never vanish
    // from the gate list — they fall back to the registration-level entry.
    if (tickets.length === 0) return true;
    return tickets.some((t: any) => t.edition_day_id === dayId);
  };

  /** True when the vendor is already marked in for the selected gate day. */
  const isEnteredForGateDay = (pv: any, dayId: string | 'all') => {
    if (dayId === 'all' || (pv.tickets || []).length === 0) return !!pv.check_in_time;
    return !!gateTicketFor(pv, dayId)?.check_in_time;
  };

  /**
   * Begin inline editing of a row's tables count (admin only).
   * `dayId` targets one paid day; omit it on single-day editions.
   */
  const startEditingTables = (pv: { id: string; tables?: number; tickets?: any[] }, dayId?: string) => {
    if (!canEditTables) return;
    setEditingTablesId(pv.id);
    setEditingTablesDayId(dayId ?? null);
    const current = dayId
      ? (pv.tickets || []).find((t: any) => t.edition_day_id === dayId)?.tables
      : pv.tables;
    setTablesDraft(String(normalizeTables(current)));
    setTablesEditError(null);
  };

  const cancelEditingTables = () => {
    setEditingTablesId(null);
    setEditingTablesDayId(null);
    setTablesDraft('');
    setTablesEditError(null);
  };

  /** Validate + persist the tables count for one paid day. */
  const saveVendorTables = async (pv: { id: string; tables?: number; tickets?: any[] }, dayId?: string) => {
    const targetDayId = dayId ?? editingTablesDayId ?? undefined;
    const raw = tablesDraft.trim();
    const next = Number(raw);
    if (!/^\d+$/.test(raw) || !Number.isInteger(next)) {
      setTablesEditError('Enter a whole number.');
      return;
    }
    if (next < 1 || next > 5) {
      setTablesEditError('Tables must be between 1 and 5.');
      return;
    }
    const current = targetDayId
      ? normalizeTables((pv.tickets || []).find((t: any) => t.edition_day_id === targetDayId)?.tables)
      : normalizeTables(pv.tables);
    if (next === current) {
      cancelEditingTables();
      return;
    }

    setSavingTablesId(pv.id);
    setTablesEditError(null);
    try {
      const res = await fetch('/api/vendors/tables', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          registrationId: pv.id,
          tables: next,
          ...(targetDayId ? { dayId: targetDayId } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Failed to update tables');
      const savedTables = normalizeTables(data?.ticket?.tables ?? next);

      setPaidVendors(prev => prev.map(p => {
        if (p.id !== pv.id) return p;
        if (!targetDayId) {
          return { ...p, tables: normalizeTables(data?.registration?.tables ?? savedTables) };
        }
        return {
          ...p,
          tickets: (p.tickets || []).map((t: any) =>
            t.edition_day_id === targetDayId ? { ...t, tables: savedTables } : t
          ),
        };
      }));
      // The registration mirror follows the first owned day; refresh silently
      // so the legacy count is never left stale after editing a later day.
      void fetchPaidVendors(true);
      cancelEditingTables();
      addToast(
        targetDayId
          ? `Day tables updated to ${savedTables}.`
          : `Tables updated to ${savedTables}.`,
        'success'
      );
    } catch (err: any) {
      setTablesEditError(err?.message || 'Failed to update tables');
    } finally {
      setSavingTablesId(null);
    }
  };

  /** Scroll the paid-vendor list to a search result and flash its row. */
  const handleJumpToVendorRow = (pv: any) => {
    // The row may live in the other tab or be hidden by an active filter.
    const targetTab: 'registered' | 'pending' = pv.hasFormData ? 'registered' : 'pending';
    setPaidVendorTab(targetTab);

    if (
      paidVendorCategoryFilter !== 'All' &&
      (pv.category || '').trim().toLowerCase() !== paidVendorCategoryFilter.trim().toLowerCase()
    ) {
      setPaidVendorCategoryFilter('All');
    }

    if (targetTab === 'registered') {
      if (gateDayId !== 'all' && !hasGateDayTicket(pv, gateDayId)) {
        setGateDayId('all');
      }
      const entered = isEnteredForGateDay(pv, gateDayId);
      if (
        (paidVendorEntryFilter === 'confirmed' && !entered) ||
        (paidVendorEntryFilter === 'awaiting' && entered)
      ) {
        setPaidVendorEntryFilter('all');
      }
    }

    setShowPaidVendorDropdown(false);
    setPaidVendorSearch('');
    setHighlightedVendorId(pv.id);
  };

  // Scroll after the target tab/filters have rendered, then fade the highlight.
  useEffect(() => {
    if (!highlightedVendorId) return;
    const scrollTimer = window.setTimeout(() => {
      const row = document.getElementById(`paid-vendor-row-${highlightedVendorId}`);
      row?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 40);
    const clearTimer = window.setTimeout(() => setHighlightedVendorId(null), 2800);
    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(clearTimer);
    };
  }, [highlightedVendorId, paidVendorTab, paidVendorEntryFilter, paidVendorCategoryFilter]);

  /** Debounced search: match paid vendors by business name, vendor name or ticket #. */
  /**
   * Local, instant match ranking. No debounce: the list is already in memory, so
   * waiting 250 ms only slows the gate down. Exact/starts-with ticket matches
   * come first because operators usually type the ticket number.
   */
  const paidVendorMatches = useMemo(() => {
    const term = paidVendorSearch.trim().toLowerCase();
    if (!term) return [];

    const scored: { pv: any; score: number }[] = [];
    for (const pv of paidVendors) {
      if (pv.payment_status !== 'paid') continue;
      // Gate search follows the selected day, so "Enter" can never mark the
      // wrong day's pass.
      const dayTicket = gateTicketFor(pv, gateDayId);
      if (gateDayId !== 'all' && !hasGateDayTicket(pv, gateDayId)) continue;
      const ticket = (dayTicket
        ? [normalizeTicketCode(dayTicket.ticket_code)]
        : [pv.ticket_number, ...(pv.tickets || []).map((t: any) => normalizeTicketCode(t.ticket_code))]
      ).filter(Boolean).join(' ').toLowerCase();
      const business = String(pv.business_name || '').toLowerCase();
      const contact = String(pv.contact_name || '').toLowerCase();

      let score = -1;
      if (ticket && ticket === term) score = 0;
      else if (ticket && ticket.startsWith(term)) score = 1;
      else if (business.startsWith(term)) score = 2;
      else if (contact.startsWith(term)) score = 3;
      else if (business.includes(term) || contact.includes(term) || ticket.includes(term)) score = 4;

      if (score >= 0) scored.push({ pv, score });
    }

    scored.sort((a, b) => a.score - b.score);
    return scored.slice(0, 8).map((item) => item.pv);
  }, [paidVendorSearch, paidVendors, gateDayId]);

  /**
   * Enter in the quick-search box means "mark this vendor in", never "undo".
   * Pressing Enter twice must not toggle someone back out at the gate.
   */
  const handleMarkVendorFromSearch = (pv: any) => {
    const ticket = gateTicketFor(pv, gateDayId);
    const alreadyIn = ticket ? !!ticket.check_in_time : !!pv.check_in_time;
    if (!alreadyIn) {
      if (ticket) handleToggleTicketEntry(pv.id, ticket);
      else handleToggleVendorEntry(pv);
    }
    setShowPaidVendorDropdown(false);
    setPaidVendorSearch('');
    // Keep the keyboard/focus in the search box for continuous gate marking.
    requestAnimationFrame(() => paidVendorSearchInputRef.current?.focus());
  };

  /** Explicit undo from the search dropdown (the row is already marked in). */
  const handleUnmarkVendorFromSearch = (pv: any) => {
    const ticket = gateTicketFor(pv, gateDayId);
    if (ticket) handleToggleTicketEntry(pv.id, ticket);
    else handleToggleVendorEntry(pv);
    setShowPaidVendorDropdown(false);
    setPaidVendorSearch('');
    requestAnimationFrame(() => paidVendorSearchInputRef.current?.focus());
  };

  // Close the dropdown when clicking outside the search box (keeps the Mark Entry click alive).
  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && paidVendorSearchWrapRef.current?.contains(target)) return;
      setShowPaidVendorDropdown(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  const fetchSurveyResponses = async () => {
    try {
      const supabase = createClient();
      if (!supabase) return;

      if (!activeRegion) {
        setSurveyResponses([]);
        return;
      }

      let query = supabase
        .from('survey_responses')
        .select(`
          id,
          submitted_at,
          source,
          surveyed_by,
          import_batch,
          vendor_id,
          vendors (
            id,
            business_name,
            contact_name,
            phone,
            category
          ),
          market_days!inner (
            id,
            name,
            region_id,
            regions (
              id,
              name
            )
          )
        `)
        .eq('market_days.region_id', activeRegion.id);

      if (activeEdition) {
        query = query.eq('context_id', activeEdition.id);
      }

      const { data, error } = await query.order('submitted_at', { ascending: false });

      if (error) {
        setSurveyResponses([]);
        return;
      }

      const resolvedData = data ?? [];
      setSurveyResponses(resolvedData);

      const activities = resolvedData.map((sr: any) => {
        const v = sr.vendors || {};
        const md = sr.market_days || {};
        return {
          id: sr.id,
          type: 'collection' as const,
          name: v.contact_name || 'Anonymous',
          phone: v.phone || undefined,
          detail: `Collected: ${v.business_name || 'General Info'} • ${md.name || 'Event'}`,
          timestamp: sr.submitted_at ? new Date(sr.submitted_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''
        };
      });
      setRecentActivities(activities);
    } catch (err: any) {
      setSurveyResponses([]);
    }
  };

  const fetchOverviewCounts = async () => {
    if (!activeEdition?.id) {
      setOverviewCounts({ paidVendors: 0, walkins: 0, surveyResponses: 0 });
      return;
    }
    try {
      const supabase = createClient();
      if (!supabase) return;

      const [paidRes, walkinRes, surveyRes] = await Promise.all([
        supabase.from('vendor_registrations').select('*', { count: 'exact', head: true })
          .eq('market_day_id', activeEdition.id)
          .eq('payment_status', 'paid'),
        supabase.from('walkins').select('*', { count: 'exact', head: true })
          .eq('market_day_id', activeEdition.id),
        supabase.from('survey_responses').select('*', { count: 'exact', head: true })
          .eq('context_id', activeEdition.id),
      ]);

      setOverviewCounts({
        paidVendors: paidRes.count ?? 0,
        walkins: walkinRes.count ?? 0,
        surveyResponses: surveyRes.count ?? 0,
      });
    } catch (err: any) {
      // Ignore non-critical load errors.
    }
  };

  const fetchRegions = async () => {
    try {
      const supabase = createClient();
      if (!supabase) return;
      const { data, error } = await supabase
        .from('regions')
        .select('id, name, slug');
      if (error) throw error;
      if (data && data.length > 0) {
        const names = data.map((r: any) => r.name);
        setRegions(names);

        const dbMarkets = data.map((r: any, idx: number) => ({
          id: r.slug || r.name.toLowerCase(),
          name: `${r.name} Regional Market`,
          type: (idx === 0 ? 'flagship' : idx === 1 ? 'regional' : 'pilot') as any,
          vendorsCount: 0
        }));
        setMarkets(dbMarkets);
        if (dbMarkets.length > 0) {
          setCurrentMarket(dbMarkets[0]);
        }
      }
    } catch (err: any) {
      // Ignore non-critical load errors.
    }
  };

  const fetchMarketDays = async () => {
    // F4 FIX: Filter by activeRegion.id so Quick Entry only shows editions
    // from the active region. Previously returned ALL market_days globally,
    // which meant Quick Entry could write to any region's edition.
    try {
      const supabase = createClient();
      if (!supabase) return;

      if (!activeRegion?.id) {
        setEditions([]);
        setQuickEntryEdition('');
        return;
      }

      const { data, error } = await supabase
        .from('market_days')
        .select('id, name, edition, status, event_date')
        .eq('region_id', activeRegion.id)
        .order('event_date', { ascending: false });

      if (error) throw error;

      if (data) {
        const mappedEditions = data
          .filter((md: any) => !isTestEdition(md))
          .map((md: any) => ({
            id: md.id,
            name: md.edition || md.name || 'Untitled Edition',
          }));
        setEditions(mappedEditions);
        // Prefer the activeEdition if set, otherwise default to the most recent
        const preferred = (activeEdition?.id && !isTestEdition(activeEdition))
          ? mappedEditions.find((e: any) => e.id === activeEdition.id)
          : null;
        if (preferred) {
          setQuickEntryEdition(preferred.id);
        } else if (mappedEditions.length > 0) {
          setQuickEntryEdition(mappedEditions[0].id);
        }
      }
    } catch (err: any) {
      // Ignore non-critical load errors.
    }
  };

  const fetchFormsAndQuestions = async () => {
    try {
      const supabase = createClient();
      if (!supabase) return;

      const { data: formsData, error: formsError } = await supabase
        .from('forms')
        .select('id, name, slug, is_active, created_at');

      if (formsError) throw formsError;

      if (formsData) {
        const mappedTemplates = formsData.map((f: any) => ({
          id: f.id,
          name: f.name,
          slug: f.slug,
          status: f.is_active ? ('active' as const) : ('draft' as const),
          questionCount: 0,
          lastEdited: f.created_at ? new Date(f.created_at).toISOString().split('T')[0] : ''
        }));

        const { data: questionsData, error: questionsError } = await supabase
          .from('survey_questions')
          .select(`
            id,
            form_id,
            question_text,
            question_type,
            is_required,
            csv_column
          `);

        if (questionsError) throw questionsError;

        if (questionsData) {
          const templatesWithCount = mappedTemplates.map((t: any) => {
            const qCount = questionsData.filter((q: any) => q.form_id === t.id).length;
            return { ...t, questionCount: qCount };
          });
          setFormTemplates(templatesWithCount);

          const questionsMap: Record<string, Question[]> = {};
          for (const t of templatesWithCount) {
            const qs = questionsData
              .filter((q: any) => q.form_id === t.id)
              .map((q: any) => ({
                id: q.id,
                text: q.question_text,
                type: q.question_type === 'select' ? 'dropdown' : q.question_type,
                required: q.is_required,
                helpText: '',
                options: q.question_type === 'select'
                  ? (q.csv_column === 'gender' ? ['Female', 'Male', 'Other'] : ['Food', 'Fashion', 'Crafts', 'Beauty', 'Electronics', 'Agriculture'])
                  : undefined
              }));
            questionsMap[t.id] = qs;
          }
          setFormQuestions(questionsMap);
        }
      }
    } catch (err: any) {
      // Ignore non-critical load errors.
    }
  };

  useEffect(() => {
    let vendorsChannel: any;
    let regionsChannel: any;
    let walkinsChannel: any;
    let responsesChannel: any;
    let vendorRegistrationsChannel: any;
    let registrationsSyncTimer: ReturnType<typeof setTimeout> | null = null;

    if (mounted && !authLoading && role && role !== 'unassigned') {
      fetchVendors();
      fetchWalkins();
      fetchSurveyResponses();
      fetchPaidVendors();
      fetchOverviewCounts();
      fetchRegions();
      fetchMarketDays();
      fetchFormsAndQuestions();

      const supabase = createClient();
      if (supabase) {
        vendorsChannel = (supabase as any)
          .channel('public-vendors-realtime')
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'vendors' },
            (payload: any) => {
              fetchVendors();
            }
          )
          .subscribe();

        regionsChannel = (supabase as any)
          .channel('public-regions-realtime')
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'regions' },
            (payload: any) => {
              fetchRegions();
            }
          )
          .subscribe();

        walkinsChannel = (supabase as any)
          .channel('public-walkins-realtime')
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'walkins' },
            (payload: any) => {
              fetchWalkins();
            }
          )
          .subscribe();

        responsesChannel = (supabase as any)
          .channel('public-responses-realtime')
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'survey_responses' },
            (payload: any) => {
              fetchSurveyResponses();
              // W6 FIX: Also refresh Overview charts so gender, age, sectors, growth %
              // update in real-time after Quick Entry or CSV import — not just the count chips.
              fetchOverviewMetrics();
            }
          )
          .subscribe();

        vendorRegistrationsChannel = (supabase as any)
          .channel('public-vendor_registrations-realtime')
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'vendor_registrations' },
            () => {
              // Bursts of gate marks each emit a row echo. Coalesce them into one
              // silent reconcile instead of refetching every registration per mark.
              // Pending marks are protected by entryOverlayRef, so a slow echo can
              // never flip a just-confirmed vendor back to "Mark Entry".
              if (registrationsSyncTimer) clearTimeout(registrationsSyncTimer);
              registrationsSyncTimer = setTimeout(() => {
                registrationsSyncTimer = null;
                fetchPaidVendors(true);
                fetchOverviewCounts();
              }, 800);
            }
          )
          .subscribe();
      }
    }

    return () => {
      if (registrationsSyncTimer) clearTimeout(registrationsSyncTimer);
      const supabase = createClient();
      if (supabase) {
        if (vendorsChannel) supabase.removeChannel(vendorsChannel);
        if (regionsChannel) supabase.removeChannel(regionsChannel);
        if (walkinsChannel) supabase.removeChannel(walkinsChannel);
        if (responsesChannel) supabase.removeChannel(responsesChannel);
        if (vendorRegistrationsChannel) supabase.removeChannel(vendorRegistrationsChannel);
      }
    };
  }, [mounted, activeRegion?.id, activeEdition?.id, authLoading, role]);

  // Walk-ins filtering states
  const [walkinRegionFilter, setWalkinRegionFilter] = useState('All');
  const [walkinEditionFilter, setWalkinEditionFilter] = useState('All');
  const [walkinBusinessTypeFilter, setWalkinBusinessTypeFilter] = useState('All');
  const [walkinMinAgeFilter, setWalkinMinAgeFilter] = useState<number | ''>('');
  const [walkinMaxAgeFilter, setWalkinMaxAgeFilter] = useState<number | ''>('');

  // Quick Entry dropdown selections
  const [quickEntryRegion, setQuickEntryRegion] = useState('');
  const [quickEntryEdition, setQuickEntryEdition] = useState('');

  // Import/Export dropdown selections
  const [uploadRegion, setUploadRegion] = useState('');
  const [uploadEdition, setUploadEdition] = useState('');

  // Create Market section creation states
  const [newRegionName, setNewRegionName] = useState('');

  const [newMarketName, setNewMarketName] = useState('');
  const [newMarketCity, setNewMarketCity] = useState('');
  const [newMarketMaturity, setNewMarketMaturity] = useState<'flagship' | 'regional' | 'pilot'>('regional');
  const [newMarketVendors, setNewMarketVendors] = useState('');

  const [newEditionMarketId, setNewEditionMarketId] = useState('');
  const [newEditionDate, setNewEditionDate] = useState('');
  const [newEditionVenue, setNewEditionVenue] = useState('');
  const [newEditionMonth, setNewEditionMonth] = useState('6');
  const [newEditionYear, setNewEditionYear] = useState('2026');

  // Search & Filters state
  const [filters, setFilters] = useState<FilterState>({
    region: 'All',
    editionId: 'All',
    gender: 'All',
    statuses: [],
    minAge: '',
    maxAge: '',
    businessType: 'All',
    registrationType: 'All',
    ratingFilter: 'All'
  });
  const [vendorSearch, setVendorSearch] = useState('');
  const [selectedVendorIds, setSelectedVendorIds] = useState<string[]>([]);

  // Rating & Export Modal States
  const [isRatingModalOpen, setIsRatingModalOpen] = useState(false);
  const [vendorToRate, setVendorToRate] = useState<any | null>(null);
  const [isBulkRatingModalOpen, setIsBulkRatingModalOpen] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    if (!supabase || !activeEdition?.id) {
      setEditionDays([]);
      setEditionDaysEditionId(null);
      setEditionDaysLoading(false);
      setGateDayId('all');
      setSelectedLinkDayIds([]);
      return;
    }

    // Clear the previous edition's days/selection synchronously. Otherwise a
    // link or quick-entry submit fired while the new days are still loading can
    // use day IDs from the edition the admin just switched away from.
    setEditionDays([]);
    setEditionDaysEditionId(null);
    setEditionDaysLoading(true);
    setGateDayId('all');
    setSelectedLinkDayIds([]);

    fetchEditionDays(supabase, activeEdition.id)
      .then((days) => {
        if (cancelled) return;
        setEditionDays(days);
        setEditionDaysEditionId(activeEdition.id);
        setEditionDaysLoading(false);
        // Default the gate list to today's day (or the first day before the
        // edition starts) so a row only ever has one entry button.
        const sorted = sortDays(days);
        const today = sorted.find((d) => isTicketDayToday(d));
        setGateDayId(sorted.length > 1 ? (today?.id || sorted[0].id) : 'all');
        // Start with NO days selected. On a multi-day edition the operator
        // must explicitly choose the paid day(s); a default of "all days" is
        // how a one-day link could silently become a two-day link.
        setSelectedLinkDayIds([]);
      })
      .catch(() => {
        if (cancelled) return;
        setEditionDays([]);
        setEditionDaysEditionId(null);
        setEditionDaysLoading(false);
        setSelectedLinkDayIds([]);
      });

    return () => {
      cancelled = true;
    };
  }, [activeEdition?.id]);

  useEffect(() => {
    if (activeNav === 'overview' && mounted && !authLoading && role && role !== 'unassigned') {
      fetchOverviewMetrics();
    }
  }, [activeNav, mounted, authLoading, role, fetchOverviewMetrics]);

  // Refresh vendor edition averages when opening the directory (weekly ratings
  // may have changed since the page first loaded).
  useEffect(() => {
    if (activeNav === 'vendors' && mounted && !authLoading && role && role !== 'unassigned') {
      fetchVendors();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeNav, mounted, authLoading, role]);

  // Drawer Panel & Modal States
  const [selectedVendorId, setSelectedVendorId] = useState<string | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [vendorHistoryExtras, setVendorHistoryExtras] = useState<{
    attendanceHistory: any[];
    editionAttributes: any[];
  } | null>(null);
  const [vendorHistoryLoading, setVendorHistoryLoading] = useState(false);
  const [isLinkModalOpen, setIsLinkModalOpen] = useState(false);

  // Load the selected vendor's real edition-by-edition history for the drawer.
  // The old drawer hard-coded "Kampala May 2026", which made every vendor look
  // like they had May/April history.
  useEffect(() => {
    if (!isDetailOpen || !selectedVendorId) {
      setVendorHistoryExtras(null);
      setVendorHistoryLoading(false);
      return;
    }

    let cancelled = false;
    const vendorId = selectedVendorId;

    const loadVendorHistory = async () => {
      const supabase = createClient();
      if (!supabase) return;

      setVendorHistoryExtras(null);
      setVendorHistoryLoading(true);
      try {
        const [responsesRes, registrationsRes] = await Promise.all([
          supabase
            .from('survey_responses')
            .select(`
              id,
              context_id,
              submitted_at,
              market_days ( id, name, event_date ),
              survey_answers ( answer, survey_questions ( csv_column ) )
            `)
            .eq('vendor_id', vendorId)
            .order('submitted_at', { ascending: true }),
          supabase
            .from('vendor_registrations')
            .select(`
              market_day_id,
              payment_status,
              market_days ( id, name, event_date )
            `)
            .eq('vendor_id', vendorId),
        ]);

        if (cancelled) return;

        type EditionBucket = {
          id: string;
          name: string;
          date: string;
          paid: boolean;
          dataCollected: boolean;
          answers: Record<string, string>;
        };

        const editions = new globalThis.Map<string, EditionBucket>();

        const bucketFor = (marketDay: any, fallbackId: string): EditionBucket => {
          const day = Array.isArray(marketDay) ? marketDay[0] : marketDay;
          const id = day?.id || fallbackId;
          const existing = editions.get(id);
          if (existing) return existing;
          const created: EditionBucket = {
            id,
            name: day?.name || 'Unknown edition',
            date: day?.event_date || '',
            paid: false,
            dataCollected: false,
            answers: {},
          };
          editions.set(id, created);
          return created;
        };

        (registrationsRes.data || []).forEach((row: any) => {
          const day = Array.isArray(row.market_days) ? row.market_days[0] : row.market_days;
          if (isTestEdition(day)) return;
          const bucket = bucketFor(row.market_days, row.market_day_id);
          if (row.payment_status === 'paid') bucket.paid = true;
        });

        (responsesRes.data || []).forEach((row: any) => {
          const day = Array.isArray(row.market_days) ? row.market_days[0] : row.market_days;
          if (isTestEdition(day)) return;
          const bucket = bucketFor(row.market_days, row.context_id || row.id);
          bucket.dataCollected = true;
          (row.survey_answers || []).forEach((answer: any) => {
            const csvColumn = answer.survey_questions?.csv_column;
            if (csvColumn && answer.answer !== undefined && answer.answer !== null && answer.answer !== '') {
              bucket.answers[csvColumn] = String(answer.answer);
            }
          });
        });

        const ATTRS: Array<{ key: string; label: string; fallbackKeys?: string[] }> = [
          { key: 'employee_count', label: 'Employee Count', fallbackKeys: ['number_of_employees'] },
          { key: 'new_hires_this_year', label: 'New Hires This Year', fallbackKeys: ['new_employees_count'] },
          { key: 'business_type', label: 'Business Classification', fallbackKeys: ['business_category', 'category'] },
          { key: 'sells_own_products', label: 'Sells Own Products?' },
          { key: 'export_ready', label: 'Export Ready?' },
          { key: 'impact_rating', label: 'Program Impact Rating' },
          { key: 'business_growth_narrative', label: 'Business Growth Narrative', fallbackKeys: ['business_growth'] },
        ];

        const ordered = [...editions.values()].sort((a, b) =>
          (a.date || '').localeCompare(b.date || '')
        );

        const attendanceHistory = ordered.map((edition, index) => ({
          editionId: edition.id,
          editionName: edition.name,
          paid: edition.paid,
          dataCollected: edition.dataCollected,
          sequenceNumber: index + 1,
        }));

        const editionAttributes = [...ordered]
          .reverse()
          .filter((edition) => Object.keys(edition.answers).length > 0)
          .map((edition) => {
            const attributes = ATTRS.flatMap(({ key, label, fallbackKeys = [] }) => {
              const answerKey = [key, ...fallbackKeys].find(
                (candidate) => edition.answers[candidate] !== undefined
              );
              if (!answerKey) return [];
              const raw = edition.answers[answerKey];
              let value = raw;
              if (key === 'impact_rating') value = `${raw}/5`;
              if (key === 'sells_own_products' || key === 'export_ready') {
                value = raw.charAt(0).toUpperCase() + raw.slice(1);
              }
              return [{
                key,
                label,
                value,
                source: 'self-reported' as const,
              }];
            });

            return {
              editionId: edition.id,
              editionName: edition.name,
              attributes,
            };
          });

        if (!cancelled) {
          setVendorHistoryExtras({ attendanceHistory, editionAttributes });
        }
      } catch (err) {
        console.error('Failed to load vendor history:', err);
        if (!cancelled) {
          setVendorHistoryExtras({ attendanceHistory: [], editionAttributes: [] });
        }
      } finally {
        if (!cancelled) setVendorHistoryLoading(false);
      }
    };

    loadVendorHistory();

    return () => {
      cancelled = true;
    };
  }, [isDetailOpen, selectedVendorId]);
  useScrollLock(isLinkModalOpen);
  const [generatedLinkUrl, setGeneratedLinkUrl] = useState('');
  const [generatedLinkUrls, setGeneratedLinkUrls] = useState<string[]>([]);
  const [generatedLinkPass, setGeneratedLinkPass] = useState('');
  const [generatedLinkSlug, setGeneratedLinkSlug] = useState('');
  const [copiedText, setCopiedText] = useState(false);

  // Multi-day edition state. `editionDaysEditionId` proves that the day list
  // and selection below belong to the CURRENT edition, not a previous one.
  const [editionDays, setEditionDays] = useState<EditionDay[]>([]);
  const [editionDaysEditionId, setEditionDaysEditionId] = useState<string | null>(null);
  const [editionDaysLoading, setEditionDaysLoading] = useState(false);
  const [selectedLinkDayIds, setSelectedLinkDayIds] = useState<string[]>([]);
  const [linkBatchCount, setLinkBatchCount] = useState(1);

  // Edit Vendor Modal State
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingVendorId, setEditingVendorId] = useState<string | null>(null);
  const [editingVendorName, setEditingVendorName] = useState<string>('');

  // Paid Vendor Collection State
  const [isPaidVendorModalOpen, setIsPaidVendorModalOpen] = useState(false);
  const [selectedPaidVendor, setSelectedPaidVendor] = useState<any>(null);

  // Vendors Directory survey collection (any vendor, not just paid)
  const [isSurveyCollectionModalOpen, setIsSurveyCollectionModalOpen] = useState(false);
  const [selectedSurveyVendor, setSelectedSurveyVendor] = useState<any>(null);

  // Vendor Form Choice Modal State
  const [isChoiceModalOpen, setIsChoiceModalOpen] = useState(false);
  const [selectedVendorForChoice, setSelectedVendorForChoice] = useState<any>(null);

  // Paid Vendor Details Edit Modal State
  const [isPaidDetailsModalOpen, setIsPaidDetailsModalOpen] = useState(false);
  const [selectedVendorForDetails, setSelectedVendorForDetails] = useState<any>(null);

  // Vendor Fee Override Edit State
  const [isVendorFeeModalOpen, setIsVendorFeeModalOpen] = useState(false);
  const [selectedVendorForFeeEdit, setSelectedVendorForFeeEdit] = useState<any>(null);

  // CSV Import Modal State
  const [isCsvImportModalOpen, setIsCsvImportModalOpen] = useState(false);

  // CSV Import History Modal State
  const [isImportHistoryOpen, setIsImportHistoryOpen] = useState(false);

  // Sync Survey Vendors to Paid Modal State
  const [isSyncVendorsModalOpen, setIsSyncVendorsModalOpen] = useState(false);

  // Incomplete Vendors Panel State
  const [showIncompleteVendors, setShowIncompleteVendors] = useState(false);

  // Duplicate Survey Response Confirmation Modal State
  const [duplicatePrompt, setDuplicatePrompt] = useState<{
    isOpen: boolean;
    vendorName: string;
    editionName: string;
    onConfirm: () => void;
    onCancel: () => void;
  } | null>(null);

  // Merge Proposal Queue Mock State
  const [mergeProposals, setMergeProposals] = useState<any[]>([]);

  // Form Builder States
  const [formTemplates, setFormTemplates] = useState<FormTemplate[]>([]);
  const [formQuestions, setFormQuestions] = useState<Record<string, Question[]>>({});
  const [editingFormId, setEditingFormId] = useState<string | null>(null);
  const [isSavingForm, setIsSavingForm] = useState(false);
  const [previewFormId, setPreviewFormId] = useState<string | null>(null);

  // Quick Entry Forms States
  const [quickEntryTab, setQuickEntryTab] = useState<'paid' | 'collection' | 'walkin'>('paid');
  const [isQuickEntryOpen, setIsQuickEntryOpen] = useState(true);

  // Quick Entry Success States
  const [paidSuccessState, setPaidSuccessState] = useState<{
    show: boolean;
    vendorName?: string;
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
  }>({
    show: false,
    vendorName: undefined,
    onAddAnother: () => { }
  });
  const [collectionSuccessState, setCollectionSuccessState] = useState<{ show: boolean; vendorName?: string; onAddAnother: () => void }>({
    show: false,
    vendorName: undefined,
    onAddAnother: () => { }
  });
  const [walkinSuccessState, setWalkinSuccessState] = useState<{ show: boolean; visitorName?: string; onAddAnother: () => void }>({
    show: false,
    visitorName: undefined,
    onAddAnother: () => { }
  });

  const [recentActivities, setRecentActivities] = useState<Array<{
    id: string;
    type: 'paid' | 'collection' | 'walkin';
    name: string;
    phone?: string;
    detail: string;
    timestamp: string;
  }>>([]);

  // Ensure DOM is fully mounted
  useEffect(() => {
    setMounted(true);
  }, []);

  // Never leave the admin shell on "Synchronizing System Data" forever. If auth
  // or the first data query stalls (iOS Safari, private browsing, a dropped
  // network handover), surface a retry screen after 20 seconds.
  useEffect(() => {
    const timer = setTimeout(() => setBootTimedOut(true), 20_000);
    return () => clearTimeout(timer);
  }, []);

  // Listen for form builder navigation from Quick Entry forms
  useEffect(() => {
    const handler = (e: Event) => {
      const customEvent = e as CustomEvent;
      const targetSlug = customEvent.detail?.formSlug;
      setActiveNav('formbuilder');
      if (targetSlug) {
        setTimeout(() => {
          const event = new CustomEvent('select-form-in-builder', { detail: { formSlug: targetSlug } });
          window.dispatchEvent(event);
        }, 200);
      }
    };
    window.addEventListener('navigate-to-form-builder', handler);
    return () => window.removeEventListener('navigate-to-form-builder', handler);
  }, []);

  // Listen for edit-vendor-from-paid events from PaidVendorCollectionModal
  useEffect(() => {
    const handler = (e: Event) => {
      const customEvent = e as CustomEvent;
      const { vendorId, vendorName } = customEvent.detail || {};
      if (vendorId) {
        setEditingVendorId(vendorId);
        setEditingVendorName(vendorName || '');
        setIsEditModalOpen(true);
      }
    };
    window.addEventListener('edit-vendor-from-paid', handler);
    return () => window.removeEventListener('edit-vendor-from-paid', handler);
  }, []);

  // Listen for 'open-incomplete-vendors' dispatched by the CSV import modal
  useEffect(() => {
    const handler = () => {
      setShowIncompleteVendors(true);
    };
    window.addEventListener('open-incomplete-vendors', handler);
    return () => window.removeEventListener('open-incomplete-vendors', handler);
  }, []);

  // Calculate duplicate merge proposals dynamically from live vendors
  useEffect(() => {
    const proposals: any[] = [];
    const seenPhones: Record<string, any> = {};
    vendors.forEach((v) => {
      if (v.phone) {
        if (seenPhones[v.phone]) {
          proposals.push({
            id: `mp-${v.id}-${seenPhones[v.phone].id}`,
            sourceVendor: v,
            targetVendorId: seenPhones[v.phone].id,
            reason: 'phone_match',
            createdAt: new Date(v.created_at || Date.now()).toISOString().slice(0, 16).replace('T', ' ')
          });
        } else {
          seenPhones[v.phone] = v;
        }
      }
    });
    setMergeProposals(proposals);
  }, [vendors]);

  if (!mounted || (loadingVendors && !bootTimedOut)) {
    return (
      <div className="min-h-dvh bg-bg flex flex-col items-center justify-center space-y-4 select-none">
        <div className="relative w-12 h-12">
          <div className="absolute inset-0 rounded-full border-4 border-sky-100"></div>
          <div className="absolute inset-0 rounded-full border-4 border-t-accent border-r-transparent border-b-transparent border-l-transparent animate-spin"></div>
        </div>
        <div className="text-center">
          <h2 className="text-xs font-bold text-text-primary uppercase tracking-wider">Synchronizing System Data</h2>
          <p className="text-[10px] text-text-secondary mt-1">Connecting to secure operations environment...</p>
        </div>
      </div>
    );
  }

  if (loadingVendors && bootTimedOut) {
    return (
      <div className="min-h-dvh bg-bg flex flex-col items-center justify-center p-6 text-center select-none">
        <div className="bg-white border border-border rounded-xl max-w-md w-full p-8 shadow-modal">
          <div className="w-14 h-14 bg-red/10 border border-red/20 rounded-full flex items-center justify-center mx-auto mb-4 text-red">
            <AlertCircle className="w-7 h-7" />
          </div>
          <h2 className="text-sm font-bold text-text-primary mb-1">Could not synchronize</h2>
          <p className="text-xs text-text-secondary leading-relaxed mb-5">
            The app could not finish connecting. Check your internet connection, then retry.
            If this keeps happening, reopen this page with <span className="font-mono">?debug=1</span> to see the error details.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 text-xs font-bold text-white cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            Retry
          </button>
        </div>
      </div>
    );
  }

  // ==========================================
  // 2. DYNAMIC QUICK ENTRY HANDLERS
  // ==========================================

  const resetPaidForm = () => {
    setPaidSuccessState(prev => ({ ...prev, show: false }));
  };

  const resetCollectionForm = () => {
    setCollectionSuccessState(prev => ({ ...prev, show: false }));
  };

  const resetWalkinForm = () => {
    setWalkinSuccessState(prev => ({ ...prev, show: false }));
  };

  const handleDynamicPhoneLookup = async (phone: string, _formSlug: string): Promise<Record<string, string> | null> => {
    try {
      const supabase = createClient();
      if (!supabase) return null;

      // Shared with the collection link: matches 0746..., 746..., +256746...
      // and prefers the profile registered for the active edition.
      const prefill = await buildVendorPrefill(supabase, phone, activeEdition?.id ?? null);

      if (!prefill.vendorId) return null;
      return Object.keys(prefill.data).length > 0 ? prefill.data : null;
    } catch (err) {
      return null;
    }
  };

  const handleDynamicPaidSubmit = async (answers: Record<string, string>) => {
    if (!activeEdition) {
      addToast("Please select an active event edition first!", "error");
      throw new Error("No active edition");
    }

    // Never submit a day selection that belongs to a previous edition or has
    // not finished loading for this edition.
    if (editionDaysLoading || editionDaysEditionId !== activeEdition.id) {
      addToast("Event days are still loading. Please try again in a moment.", "error");
      throw new Error("Edition days not ready");
    }
    if (editionDays.length === 0) {
      addToast("No event days are configured for this edition.", "error");
      throw new Error("No event days configured");
    }

    try {
      const supabase = createClient();
      if (!supabase) throw new Error("Supabase client is not initialized.");

      const phone = answers.phone || answers.phone_number || '';
      const contactName = answers.contact_name || '';
      const businessName = answers.business_name || '';
      const category = answers.category || '';
      const amountPaid = answers.amount_paid ? parseFloat(answers.amount_paid) : 0;
      const paymentStatus = answers.payment_status || 'paid';

      // Only issue tickets for the day(s) the operator explicitly selected in
      // the Quick Entry panel. Multi-day editions must never silently fall back
      // to "all days" — that would hand a Day 1-only vendor a Day 2 pass too.
      const selectedDayIds =
        editionDays.length > 1
          ? sortDays(editionDays)
              .map((day) => day.id)
              .filter((id) => selectedLinkDayIds.includes(id))
          : [];

      if (editionDays.length > 1 && selectedDayIds.length === 0) {
        addToast("Choose at least one paid day for this vendor.", "error");
        throw new Error("No paid day selected");
      }

      // Atomic per-edition allocation shared with the single-use link flow.
      // Guarantees a unique, sequential ticket even if several admins register
      // vendors at the same moment.
      const { data: rpcData, error: rpcError } = await supabase.rpc('register_paid_vendor_admin_multi', {
        p_edition_id: activeEdition.id,
        p_phone: phone,
        p_contact_name: contactName,
        p_business_name: businessName,
        p_category: category,
        p_email: answers.email || '',
        p_amount_paid: Number.isFinite(amountPaid) ? amountPaid : 0,
        p_payment_status: paymentStatus,
        p_day_ids: editionDays.length > 1 ? selectedDayIds : null,
      });

      if (rpcError) throw new Error(rpcError.message);

      const rpcRow = (Array.isArray(rpcData) ? rpcData[0] : rpcData) as any;
      if (!rpcRow) {
        throw new Error('Could not issue ticket. Please retry.');
      }

      const ticketData = buildMultiTicketData(
        rpcRow,
        extractPaidFields(answers),
        activeEdition.name
      );

      fetchPaidVendors();
      fetchVendors();
      fetchOverviewCounts();
      incrementVendorsCount();

      const timeString = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      setRecentActivities(prev => [{
        id: crypto.randomUUID(),
        type: 'paid',
        name: contactName,
        phone: phone,
        detail: businessName ? `${businessName} • UGX ${amountPaid.toLocaleString()}` : `UGX ${amountPaid.toLocaleString()}`,
        timestamp: timeString
      }, ...prev]);

      setPaidSuccessState({
        show: true,
        vendorName: contactName,
        ticketData,
        onAddAnother: () => resetPaidForm()
      });

      addToast(`Paid vendor "${contactName}" registered successfully!`, "success");
    } catch (err: any) {
      addToast("Error saving vendor: " + (err.message || err), "error");
      throw err;
    }
  };

  const handleDynamicCollectionSubmit = async (answers: Record<string, string>) => {
    if (!activeEdition) {
      addToast("Please select an active event edition first!", "error");
      throw new Error("No active edition");
    }

    try {
      const supabase = createClient();
      if (!supabase) throw new Error("Supabase client is not initialized.");

      const phone = answers.phone || answers.phone_number || '';
      const contactName = answers.contact_name || answers.full_name || answers.name || '';

      // Match the same vendor the phone lookup found, even when the collector
      // types 0746..., 746... or +256746.... Without this, a paid vendor would
      // be duplicated as a "new vendor" on submit.
      const matchedVendor = await findVendorByPhone(supabase, phone, activeEdition.id);

      let vendorId: string;
      if (!matchedVendor) {
        const businessName = answers.business_name || '';
        const { data: newVendor, error: vErr } = await supabase
          .from('vendors')
          .insert({
            business_name: businessName || contactName || 'Unknown Vendor',
            contact_name: contactName,
            phone,
            email: answers.email || '',
            category: answers.business_category || '',
            is_active: true,
          })
          .select();
        if (vErr || !newVendor || newVendor.length === 0) {
          addToast('Failed to create vendor', 'error');
          throw new Error('Vendor creation failed');
        }
        vendorId = newVendor[0].id;
      } else {
        vendorId = matchedVendor.id;
      }

      const { data: formData, error: fError } = await supabase
        .from('forms')
        .select('id')
        .eq('slug', 'vendor_data_collection')
        .limit(1)
        .single();

      if (fError) throw fError;
      const formId = formData.id;

      const { data: questions, error: qError } = await supabase
        .from('survey_questions')
        .select('id, csv_column, question_text, question_type, is_required, options, sort_order, section_id')
        .eq('form_id', formId);

      if (qError) throw qError;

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

      let responseId: string;
      const { data: existingResp } = await supabase
        .from('survey_responses')
        .select('id')
        .eq('vendor_id', vendorId)
        .eq('context_id', activeEdition.id)
        .maybeSingle();

      if (existingResp?.id) {
        responseId = existingResp.id;

        // Duplicate detected — prompt user to replace existing data or cancel
        const shouldReplace = await new Promise<boolean>((resolve) => {
          setDuplicatePrompt({
            isOpen: true,
            vendorName: contactName || answers.business_name || 'This Vendor',
            editionName: activeEdition.name,
            onConfirm: () => {
              setDuplicatePrompt(null);
              resolve(true);
            },
            onCancel: () => {
              setDuplicatePrompt(null);
              resolve(false);
            },
          });
        });

        if (!shouldReplace) {
          addToast('Update cancelled. Existing survey data was kept.');
          return;
        }

        // User confirmed replacement — update existing survey_responses row
        const updatePayload: Record<string, any> = {
          submitted_at: new Date().toISOString(),
        };
        if (questionSnapshot.length > 0) {
          updatePayload.form_schema_snapshot = questionSnapshot;
        }
        try {
          await supabase.from('survey_responses').update(updatePayload).eq('id', responseId);
        } catch {
          await supabase.from('survey_responses').update({ submitted_at: new Date().toISOString() }).eq('id', responseId);
        }
      } else {
        try {
          const snapshotPayload: Record<string, any> = {
            form_id: formId,
            context_type: 'market_day',
            context_id: activeEdition.id,
            vendor_id: vendorId,
            source: 'manual',
            submitted_at: new Date().toISOString(),
          };
          if (questionSnapshot.length > 0) {
            snapshotPayload.form_schema_snapshot = questionSnapshot;
          }

          const { data: resData, error: resError } = await supabase
            .from('survey_responses')
            .insert(snapshotPayload)
            .select();

          if (resError && (resError.code === '23505' || resError.message?.includes('unique'))) {
            const { data: fallbackRow } = await supabase
              .from('survey_responses')
              .select('id')
              .eq('vendor_id', vendorId)
              .eq('context_id', activeEdition.id)
              .maybeSingle();
            if (fallbackRow?.id) {
              responseId = fallbackRow.id;
            } else {
              throw resError;
            }
          } else if (resError) {
            throw resError;
          } else {
            if (!resData || resData.length === 0) throw new Error("Failed to insert survey response.");
            responseId = resData[0].id;
          }
        } catch (snapshotErr: any) {
          const isColumnMissing =
            snapshotErr?.code === '42703' ||
            (typeof snapshotErr?.message === 'string' &&
              snapshotErr.message.includes('form_schema_snapshot'));
          if (isColumnMissing) {
            const { data: resData, error: fallbackErr } = await supabase
              .from('survey_responses')
              .insert({
                form_id: formId,
                context_type: 'market_day',
                context_id: activeEdition.id,
                vendor_id: vendorId,
                source: 'manual',
                submitted_at: new Date().toISOString(),
              })
              .select();
            if (fallbackErr) throw fallbackErr;
            if (!resData || resData.length === 0) throw new Error("Failed to insert survey response.");
            responseId = resData[0].id;
          } else {
            throw snapshotErr;
          }
        }
      }

      const answersToInsert = [];
      for (const [csvCol, val] of Object.entries(answers)) {
        if (val !== undefined && val !== null && val !== '') {
          const q = (questions || []).find((q: any) => q.csv_column === csvCol);
          if (q) {
            answersToInsert.push({
              response_id: responseId,
              question_id: q.id,
              answer: String(val)
            });
          }
        }
      }

      if (answersToInsert.length > 0) {
        await supabase.from('survey_answers').delete().eq('response_id', responseId);
        const { error: ansError } = await supabase.from('survey_answers').insert(answersToInsert);
        if (ansError) {
          console.warn('survey_answers insert warning:', ansError.message);
        }
      }

      // Auto-create walk-in record — surveyed vendor counts as present
      const { error: walkErr } = await supabase.from('walkins').insert({
        id: responseId,
        market_day_id: activeEdition.id,
        full_name: contactName,
        phone,
        email: answers.email || '',
        business_type: answers.business_category || '',
        age: answers.age ? parseInt(answers.age) : null,
        recorded_at: new Date().toISOString(),
      });
      if (walkErr) {
      }

      fetchSurveyResponses();
      fetchVendors();
      fetchOverviewCounts();

      const timeString = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      setRecentActivities(prev => [{
        id: crypto.randomUUID(),
        type: 'collection',
        name: contactName,
        phone: phone,
        detail: `Collected: ${answers.business_name || 'General Info'} • ${activeEdition?.name || 'Event'}`,
        timestamp: timeString
      }, ...prev]);

      setCollectionSuccessState({
        show: true,
        vendorName: contactName,
        onAddAnother: () => resetCollectionForm()
      });

      addToast(`Field collection sheet for "${contactName}" saved!`, "success");
    } catch (err: any) {
      if (err.message === "Vendor not found" || err.message === "No active edition") {
        throw err;
      }
      addToast("Error submitting survey: " + (err.message || err), "error");
      throw err;
    }
  };

  const handleDynamicWalkinSubmit = async (answers: Record<string, string>) => {
    if (!activeEdition) {
      addToast("Please select an active event edition first!", "error");
      throw new Error("No active edition");
    }

    try {
      const supabase = createClient();
      if (!supabase) throw new Error("Supabase client is not initialized.");

      const fullName = answers.full_name || 'Anonymous Visitor';
      const phone = answers.phone || '';
      const email = answers.email || '';
      const businessType = answers.business_type || '';
      const age = answers.age ? parseInt(answers.age) : null;

      const { error } = await supabase
        .from('walkins')
        .insert({
          market_day_id: activeEdition.id,
          full_name: fullName,
          phone: phone,
          email: email,
          business_type: businessType,
          age: age,
          recorded_at: new Date().toISOString()
        });

      if (error) throw error;

      fetchWalkins();
      fetchOverviewCounts();
      incrementWalkinsCount();

      const timeString = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      setRecentActivities(prev => [{
        id: crypto.randomUUID(),
        type: 'walkin',
        name: fullName,
        phone: phone,
        detail: businessType || 'Walk-in Guest',
        timestamp: timeString
      }, ...prev]);

      setWalkinSuccessState({
        show: true,
        visitorName: fullName,
        onAddAnother: () => resetWalkinForm()
      });

      addToast("Walk-in guest logged successfully!", "success");
    } catch (err: any) {
      if (err.message === "No active edition") throw err;
      addToast("Error submitting walk-in: " + (err.message || err), "error");
      throw err;
    }
  };

  const handleCreateRegion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRegionName.trim()) return;
    if (regions.includes(newRegionName.trim())) {
      alert('Region already exists!');
      return;
    }
    try {
      const supabase = createClient();
      if (!supabase) throw new Error("Supabase client is not initialized.");

      const { error } = await supabase
        .from('regions')
        .insert({
          name: newRegionName.trim(),
          slug: newRegionName.trim().toLowerCase()
        });

      if (error) throw error;

      setNewRegionName('');
      alert('Region created successfully!');
    } catch (err: any) {
      alert("Error creating region: " + (err.message || err));
    }
  };

  // F1 FIX: This function was dead code — it inserted without is_active, used
  // alert() instead of toast, and never refreshed or switched to the new region.
  // The "Create Market" section in the JSX now uses <MarketConfigurationPanel />
  // which handles the full region/edition creation flow correctly.
  // Stubbed here to avoid removing potentially wired references.
  const handleCreateMarket = async (e: React.FormEvent) => {
    e.preventDefault();
    addToast('Use the Create Market panel to create regions and editions.', 'error');
  };


  const handleCreateEdition = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEditionMarketId || !newEditionDate.trim() || !newEditionVenue.trim()) return;
    try {
      const supabase = createClient();
      if (!supabase) throw new Error("Supabase client is not initialized.");

      const { data: regionData, error: regError } = await supabase
        .from('regions')
        .select('id, name')
        .eq('slug', newEditionMarketId)
        .limit(1);

      if (regError) throw regError;
      if (!regionData || regionData.length === 0) {
        throw new Error("Region not found for market " + newEditionMarketId);
      }

      const regionId = regionData[0].id;
      const regionName = regionData[0].name;
      const dateStr = `${newEditionYear}-${newEditionMonth.padStart(2, '0')}-01`;

      const { error: insertError } = await supabase
        .from('market_days')
        .insert({
          name: `${regionName} ${newEditionDate}`,
          region_id: regionId,
          event_date: dateStr,
          status: 'completed'
        });

      if (insertError) throw insertError;

      setNewEditionDate('');
      setNewEditionVenue('');
      alert('Upcoming Edition created successfully!');
    } catch (err: any) {
      alert("Error creating edition: " + (err.message || err));
    }
  };



  const handleApproveMerge = async (proposalId: string, source: any, targetId: string) => {
    try {
      const supabase = createClient();
      if (!supabase) return;

      // Update target vendor to active/loyal
      const { error: updateError } = await supabase
        .from('vendors')
        .update({ is_active: true })
        .eq('id', targetId);

      if (updateError) throw updateError;

      // Delete source duplicate vendor
      const { error: deleteError } = await supabase
        .from('vendors')
        .delete()
        .eq('id', source.id);

      if (deleteError) throw deleteError;

      alert('Merge approved and duplicate record removed!');
    } catch (err: any) {
      alert("Error merging profiles: " + (err.message || err));
    }
  };

  const handleRejectMerge = (proposalId: string) => {
    setMergeProposals(prev => prev.filter(p => p.id !== proposalId));
  };

  // Link Generator
  const handleGenerateLink = async (formId: string) => {
    const template = formTemplates.find(t => t.id === formId);
    if (!template) {
      addToast("Form template not found", "error");
      return;
    }

    if (!activeEdition) {
      addToast("Please select an active edition before generating a link", "error");
      return;
    }

    const isPaid = template.slug === 'paid_vendor_registration';
    if (isPaid && (editionDaysLoading || editionDaysEditionId !== activeEdition.id)) {
      addToast("Event days are still loading. Please try again in a moment.", "error");
      return;
    }
    if (isPaid && editionDays.length === 0) {
      addToast("No event days are configured for this edition.", "error");
      return;
    }
    const allowedDayIds = isPaid && editionDays.length > 1
      ? sortDays(editionDays).map((day) => day.id).filter((id) => selectedLinkDayIds.includes(id))
      : [];
    if (isPaid && editionDays.length > 1 && allowedDayIds.length === 0) {
      addToast("Choose at least one paid day for this vendor.", "error");
      return;
    }

    try {
      const supabase = createClient();
      if (!supabase) throw new Error("Client not initialized");

      const token = crypto.randomUUID();
      const baseUrl = getPublicAppOrigin();
      const linkUrl = `${baseUrl}/collect/${token}`;

      const linkPayload: Record<string, unknown> = {
        token,
        form_slug: template.slug,
        edition_id: activeEdition.id,
        is_single_use: isPaid,
      };
      if (isPaid && allowedDayIds.length > 0) {
        linkPayload.allowed_day_ids = allowedDayIds;
      }

      const { error: linkError } = await supabase
        .from('form_links')
        .insert(linkPayload);
      if (linkError) throw linkError;

      setGeneratedLinkUrl(linkUrl);
      setGeneratedLinkPass(activeEdition.name);
      setGeneratedLinkSlug(template.slug);
      setIsLinkModalOpen(true);
    } catch (err: any) {
      addToast("Failed to generate link: " + (err.message || err), "error");
    }
  };

  const handleGenerateQuickEntryLink = async () => {
    const slugMap: Record<string, string> = {
      paid: 'paid_vendor_registration',
      collection: 'vendor_data_collection',
      walkin: 'walkin_registration',
    };
    const slug = slugMap[quickEntryTab];
    if (!slug) {
      addToast("Unknown form type", "error");
      return;
    }

    if (!activeEdition) {
      addToast("Please select an active edition before generating a link", "error");
      return;
    }

    const isPaid = slug === 'paid_vendor_registration';
    if (isPaid && (editionDaysLoading || editionDaysEditionId !== activeEdition.id)) {
      addToast("Event days are still loading. Please try again in a moment.", "error");
      return;
    }
    if (isPaid && editionDays.length === 0) {
      addToast("No event days are configured for this edition.", "error");
      return;
    }

    try {
      const supabase = createClient();
      if (!supabase) throw new Error("Client not initialized");

      // Multi-day paid links must explicitly say which days were paid for.
      const allowedDayIds = isPaid && editionDays.length > 1
        ? sortDays(editionDays).map((day) => day.id).filter((id) => selectedLinkDayIds.includes(id))
        : [];
      if (isPaid && editionDays.length > 1 && allowedDayIds.length === 0) {
        addToast("Choose at least one paid day for this vendor.", "error");
        return;
      }

      const count = isPaid ? Math.max(1, Math.min(50, Number(linkBatchCount) || 1)) : 1;
      const baseUrl = getPublicAppOrigin();
      const urls: string[] = [];

      for (let i = 0; i < count; i++) {
        const token = crypto.randomUUID();
        urls.push(`${baseUrl}/collect/${token}`);
        const linkPayload: Record<string, unknown> = {
          token,
          form_slug: slug,
          edition_id: activeEdition.id,
          is_single_use: isPaid,
        };
        if (isPaid && allowedDayIds.length > 0) {
          // Never strip this column as a "fallback": an unscoped paid link can
          // otherwise issue a ticket for a day the vendor did not buy.
          linkPayload.allowed_day_ids = allowedDayIds;
        }

        const { error: linkError } = await supabase.from('form_links').insert(linkPayload);
        if (linkError) throw linkError;
      }

      setGeneratedLinkUrl(urls[0] || '');
      setGeneratedLinkUrls(urls);
      setGeneratedLinkPass(activeEdition.name);
      setGeneratedLinkSlug(slug);
      setIsLinkModalOpen(true);
    } catch (err: any) {
      addToast("Failed to generate link: " + (err.message || err), "error");
    }
  };

  const handleCopyLink = () => {
    const text = generatedLinkUrls.length > 1 ? generatedLinkUrls.join('\n') : generatedLinkUrl;
    navigator.clipboard.writeText(text);
    setCopiedText(true);
    setTimeout(() => setCopiedText(false), 2000);
  };

  // Form Builder saves
  const handleSaveQuestions = (questions: Question[]) => {
    if (!editingFormId) return;

    setIsSavingForm(true);
    setTimeout(() => {
      // Update questions
      setFormQuestions(prev => ({
        ...prev,
        [editingFormId]: questions
      }));

      // Update template questionCount
      setFormTemplates(prev => prev.map(t => {
        if (t.id === editingFormId) {
          return {
            ...t,
            questionCount: questions.length,
            lastEdited: new Date().toISOString().split('T')[0]
          };
        }
        return t;
      }));

      setIsSavingForm(false);
      setEditingFormId(null);
    }, 800);
  };

  // Convert currently selected vendor to rich format, then attach the real
  // edition history loaded from the database (never invented editions).
  // NOTE: keep this as a plain computation — this code runs after the
  // `!mounted || loadingVendors` early return, so it must not call hooks.
  const activeVendorDetailBase = getVendorDetailData(vendors.find(v => v.id === selectedVendorId));
  const activeVendorDetail = activeVendorDetailBase && vendorHistoryExtras
    ? { ...activeVendorDetailBase, ...vendorHistoryExtras }
    : activeVendorDetailBase;

  // ==========================================
  // 3. STATS COMPUTATION FOR DASHBOARD
  // ==========================================

  // Filter vendors based on user controls
  const filteredVendors = vendors.filter(v => {
    // Search filter
    if (vendorSearch) {
      const term = vendorSearch.toLowerCase();
      const matchesSearch =
        v.name.toLowerCase().includes(term) ||
        v.phone.includes(term) ||
        v.businessName.toLowerCase().includes(term);
      if (!matchesSearch) return false;
    }

    // Region filter
    if (filters.region !== 'All' && v.region !== filters.region) {
      return false;
    }

    // Gender filter
    if (filters.gender !== 'All' && v.gender?.toLowerCase() !== filters.gender.toLowerCase()) {
      return false;
    }

    // Business classification filter
    if (filters.businessType !== 'All' && v.businessType !== filters.businessType) {
      return false;
    }

    // Status filter (multi-select)
    if (filters.statuses.length > 0 && !filters.statuses.includes(v.status.charAt(0).toUpperCase() + v.status.slice(1))) {
      return false;
    }

    // Age filters
    if (filters.minAge !== '' && v.age < filters.minAge) return false;
    if (filters.maxAge !== '' && v.age > filters.maxAge) return false;

    // Registration type filter
    if (filters.registrationType && filters.registrationType !== 'All') {
      if (filters.registrationType === 'both') {
        if (v.registrationType !== 'both') return false;
      } else if (filters.registrationType === 'paid') {
        if (v.registrationType !== 'paid' && v.registrationType !== 'both') return false;
      } else if (filters.registrationType === 'survey') {
        if (v.registrationType !== 'survey' && v.registrationType !== 'both') return false;
      }
    }

    // Marketing Power Rating filter (uses the automatic edition average)
    if (filters.ratingFilter && filters.ratingFilter !== 'All') {
      const ratingValue =
        v.editionAvgRating !== null && v.editionAvgRating !== undefined
          ? Number(v.editionAvgRating)
          : v.rating !== null && v.rating !== undefined
            ? Number(v.rating)
            : null;

      if (!matchesRatingFilter(ratingValue, filters.ratingFilter as RatingFilterKey)) return false;
    }

    return true;
  });

  // LiveCounter helper values
  const totalUniqueVendorsCount = vendors.length;
  const dataCollectedListCount = vendors.filter(v => v.employeeCount && v.businessType).length;

  if (!activeRegion) {
    return (
      <div className="flex min-h-dvh bg-bg items-center justify-center p-6 text-left select-none">
        <div className="max-w-md w-full bg-white border border-border rounded-xl p-6 shadow-xl space-y-6">
          <div className="text-center space-y-2">
            <div className="w-12 h-12 rounded-full bg-sky-50 text-accent flex items-center justify-center mx-auto">
              <Map className="w-6 h-6" />
            </div>
            <h2 className="text-lg font-bold text-text-primary uppercase tracking-wider">
              {isRegionLocked ? 'Region Not Assigned' : 'Select Workspace Region'}
            </h2>
            <p className="text-xs text-text-secondary">
              {isRegionLocked
                ? 'An administrator must assign your region before you can access operational data.'
                : 'Choose a region to scope your data session and operational activities.'}
            </p>
          </div>

          <div className="space-y-2.5">
            {ctxRegions.length === 0 ? (
              <div className="text-center py-6">
                {loadingRegions ? (
                  <div className="flex items-center gap-2 justify-center text-text-tertiary">
                    <Loader2 className="w-5 h-5 animate-spin text-accent" />
                    <span>Loading operational regions...</span>
                  </div>
                ) : (
                  <p className="text-xs text-text-tertiary">
                    {isRegionLocked
                      ? 'No region is currently assigned to your account.'
                      : 'No active operational regions found. Please create one below.'}
                  </p>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2.5 max-h-[220px] overflow-y-auto pr-1">
                {ctxRegions.map((reg) => (
                  <button
                    key={reg.id}
                    onClick={() => switchRegion(reg)}
                    className="flex items-center justify-between p-3.5 bg-white border border-border hover:border-accent hover:bg-sky-50/50 text-xs font-bold text-text-primary rounded-lg transition-all text-left cursor-pointer"
                  >
                    <span>{reg.name} Region</span>
                    <ChevronRight className="w-4 h-4 text-text-tertiary" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {!isRegionLocked && (
            <div className="border-t border-border/40 pt-4 text-center">
              <button
                onClick={() => {
                  const name = window.prompt("Enter new region name:");
                  if (name && name.trim()) {
                    handleCreateRegionFromName(name.trim());
                  }
                }}
                className="text-xs font-bold text-green hover:underline flex items-center justify-center gap-1.5 mx-auto cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Create New Region</span>
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  const parseCSV = (text: string): string[][] => {
    const lines = text.split(/\r?\n/);
    return lines
      .map(line => {
        const result = [];
        let current = '';
        let inQuotes = false;
        for (let i = 0; i < line.length; i++) {
          const char = line[i];
          if (char === '"') {
            inQuotes = !inQuotes;
          } else if (char === ',' && !inQuotes) {
            result.push(current.trim());
            current = '';
          } else {
            current += char;
          }
        }
        result.push(current.trim());
        return result;
      })
      .filter(row => row.length > 0 && row.some(cell => cell !== ''));
  };

  const parseCSVToObjects = (text: string, delimiter: string = ','): Record<string, string>[] => {
    const lines = text.split(/\r?\n/);
    if (lines.length === 0) return [];

    const headers = parseCSVRow(lines[0], delimiter);
    const results: Record<string, string>[] = [];

    for (let i = 1; i < lines.length; i++) {
      if (!lines[i].trim()) continue;
      const values = parseCSVRow(lines[i], delimiter);
      const rowObj: Record<string, string> = {};
      headers.forEach((header, index) => {
        rowObj[header] = values[index] || '';
      });
      results.push(rowObj);
    }
    return results;
  };

  const parseCSVRow = (line: string, delimiter: string = ','): string[] => {
    const result = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      if (char === '"') {
        inQuotes = !inQuotes;
      } else if (char === delimiter && !inQuotes) {
        result.push(current.trim());
        current = '';
      } else {
        current += char;
      }
    }
    result.push(current.trim());
    return result;
  };

  const normalizePhone = (p: string): string => {
    if (!p) return '';
    let clean = p.replace(/\D/g, '');
    if (clean.startsWith('0')) {
      clean = '256' + clean.slice(1);
    }
    return clean;
  };

  const downloadCSV = (csvContent: string, filename: string) => {
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleImportCollectedData = async (file: File) => {
    if (!activeEdition?.id) {
      addToast("Select an edition before importing", "error");
      return;
    }

    const confirmed = window.confirm(
      `Import to ${activeEdition.name}?\n\nMake sure this is the correct edition.`
    );
    if (!confirmed) return;

    if (isImporting) return;
    setIsImporting(true);

    try {
      const supabase = createClient();
      if (!supabase) throw new Error("Supabase not initialized");

      const results = await importCSV(
        file,
        activeEdition,
        supabase,
        (current, total) => {
          addToast(`Importing ${current} of ${total}...`, "success");
        }
      );

      addToast(
        `Import complete: ${results.success} vendors imported, ${results.failed} failed`,
        results.failed > 0 ? "error" : "success"
      );

      fetchVendors();
      fetchSurveyResponses();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      addToast(`Import failed: ${message}`, "error");
    } finally {
      setIsImporting(false);
    }
  };

  const handleImportWalkins = async (file: File) => {
    if (!activeEdition || !activeRegion) {
      addToast("Please select an active workspace (region & edition) first!", "error");
      return;
    }

    try {
      const text = await file.text();
      const rows = parseCSVToObjects(text);
      if (rows.length === 0) {
        addToast("CSV is empty", "error");
        return;
      }

      const supabase = createClient();
      if (!supabase) throw new Error("Supabase not initialized");

      const total = rows.length;
      const walkinRows = rows.map(row => ({
        market_day_id: activeEdition.id,
        full_name: row['Full Name'] || '',
        phone: String(row['Phone Number'] || ''),
        email: row['Email'] || '',
        business_type: row['Business Type'] || '',
        age: parseInt(row['Age']) || null,
        recorded_at: new Date().toISOString()
      }));

      let inserted = 0;
      for (let i = 0; i < walkinRows.length; i += 50) {
        const chunk = walkinRows.slice(i, i + 50);
        const { error } = await supabase
          .from('walkins')
          .insert(chunk);
        if (error) {
        } else {
          inserted += chunk.length;
        }
        addToast(`Importing walk-in ${Math.min(i + 50, total)} of ${total}...`, "success");
      }

      addToast(`${inserted} walk-ins imported successfully`, "success");
      fetchWalkins();
    } catch (err: any) {
      addToast("Import failed: " + err.message, "error");
    }
  };

  const handleExportVendors = async () => {
    if (!activeRegion) {
      addToast("Please select an active region first!", "error");
      return;
    }
    try {
      const supabase = createClient();
      if (!supabase) throw new Error("Supabase not initialized");

      const { data, error } = await supabase
        .from('survey_responses')
        .select(`
          vendor_id,
          vendors (
            id,
            business_name,
            contact_name,
            phone,
            email,
            category,
            is_active
          ),
          market_days!inner (
            region_id
          )
        `)
        .eq('market_days.region_id', activeRegion.id);

      if (error) throw error;

      const uniqueVendors: any[] = [];
      const seenIds = new Set();
      (data || []).forEach((row: any) => {
        const v = row.vendors;
        if (v && !seenIds.has(v.id)) {
          seenIds.add(v.id);
          uniqueVendors.push(v);
        }
      });

      let csvContent = "ID,Contact Name,Business Name,Phone,Email,Category,Is Active\n";
      uniqueVendors.forEach(v => {
        csvContent += `"${v.id}","${(v.contact_name || '').replace(/"/g, '""')}","${(v.business_name || '').replace(/"/g, '""')}","${v.phone || ''}","${v.email || ''}","${v.category || ''}","${v.is_active ? 'Yes' : 'No'}"\n`;
      });

      downloadCSV(csvContent, `vendors_export_${activeRegion.slug}.csv`);
      addToast("Vendors list exported successfully!", "success");
    } catch (err: any) {
      addToast("Export failed: " + err.message, "error");
    }
  };

  const handleExportWalkins = async () => {
    if (!activeRegion) {
      addToast("Please select an active region first!", "error");
      return;
    }
    try {
      const supabase = createClient();
      if (!supabase) throw new Error("Supabase not initialized");

      const { data, error } = await supabase
        .from('walkins')
        .select(`
          id,
          full_name,
          phone,
          email,
          business_type,
          age,
          recorded_at,
          market_days!inner (
            region_id
          )
        `)
        .eq('market_days.region_id', activeRegion.id);

      if (error) throw error;

      let csvContent = "ID,Full Name,Phone,Email,Business Type,Age,Recorded At\n";
      (data || []).forEach(w => {
        const name = (w.full_name || '').replace(/"/g, '""');
        const phone = (w.phone || '').replace(/"/g, '""');
        const email = (w.email || '').replace(/"/g, '""');
        const businessType = (w.business_type || '').replace(/"/g, '""');
        const age = w.age ?? '';

        csvContent += `"${w.id}","${name}","${phone}","${email}","${businessType}","${age}","${w.recorded_at || ''}"\n`;
      });

      downloadCSV(csvContent, `walkins_export_${activeRegion.slug}.csv`);
      addToast("Walk-in records exported successfully!", "success");
    } catch (err: any) {
      addToast("Export failed: " + err.message, "error");
    }
  };

  const handleExportResponses = async () => {
    if (!activeRegion) {
      addToast("Please select an active region first!", "error");
      return;
    }
    try {
      const supabase = createClient();
      if (!supabase) throw new Error("Supabase not initialized");

      const { data, error } = await supabase
        .from('survey_responses')
        .select(`
          id,
          submitted_at,
          source,
          surveyed_by,
          vendor_id,
          vendors (
            contact_name,
            business_name,
            phone
          ),
          market_days!inner (
            name,
            region_id
          ),
          forms (
            name
          )
        `)
        .eq('market_days.region_id', activeRegion.id);

      if (error) throw error;

      let csvContent = "Response ID,Event Edition,Form Name,Contact Name,Business Name,Phone,Source,Submitted At\n";
      (data || []).forEach(sr => {
        const v = (sr as any).vendors || {};
        const md = (sr as any).market_days || {};
        const form = (sr as any).forms || {};

        csvContent += `"${sr.id}","${(md.name || '').replace(/"/g, '""')}","${(form.name || '').replace(/"/g, '""')}","${(v.contact_name || '').replace(/"/g, '""')}","${(v.business_name || '').replace(/"/g, '""')}","${v.phone || ''}","${sr.source || ''}","${sr.submitted_at || ''}"\n`;
      });

      downloadCSV(csvContent, `survey_responses_export_${activeRegion.slug}.csv`);
      addToast("Survey responses exported successfully!", "success");
    } catch (err: any) {
      addToast("Export failed: " + err.message, "error");
    }
  };

  const handleClearEditionData = async () => {
    if (!activeEdition) {
      addToast("Please select an active edition first!", "error");
      return;
    }
    const confirmed = window.confirm("Are you sure you want to clear all survey responses and imported vendor data for the active edition? This action cannot be undone.");
    if (!confirmed) return;

    try {
      const supabase = createClient();
      if (!supabase) throw new Error("Supabase not initialized");

      // 1. Get all vendor IDs associated with survey responses for this edition
      const { data: responses, error: fetchErr } = await supabase
        .from('survey_responses')
        .select('id, vendor_id')
        .eq('context_id', activeEdition.id);

      if (fetchErr) throw fetchErr;

      const vendorIds = responses?.map(r => r.vendor_id).filter(Boolean) || [];
      const responseIds = responses?.map(r => r.id).filter(Boolean) || [];

      // 2. Delete survey responses & answers
      if (responseIds.length > 0) {
        await supabase
          .from('survey_answers')
          .delete()
          .in('response_id', responseIds);
      }

      const { error: respErr } = await supabase
        .from('survey_responses')
        .delete()
        .eq('context_id', activeEdition.id);

      if (respErr) throw respErr;

      // 3. Delete vendors that have no other responses or registrations
      if (vendorIds.length > 0) {
        const { data: otherRegs } = await supabase
          .from('vendor_registrations')
          .select('vendor_id')
          .in('vendor_id', vendorIds);

        const { data: otherResps } = await supabase
          .from('survey_responses')
          .select('vendor_id')
          .in('vendor_id', vendorIds);

        const keepVendorIds = new Set([
          ...(otherRegs?.map(r => r.vendor_id) || []),
          ...(otherResps?.map(r => r.vendor_id) || [])
        ]);

        const deleteVendorIds = vendorIds.filter(id => !keepVendorIds.has(id));
        if (deleteVendorIds.length > 0) {
          const { error: vendErr } = await supabase
            .from('vendors')
            .delete()
            .in('id', deleteVendorIds);
          if (vendErr) {
          }
        }
      }

      addToast("Successfully cleared all survey responses and imported vendors for this edition.", "success");
      fetchVendors();
      fetchSurveyResponses();
    } catch (err: any) {
      addToast("Failed to clear data: " + err.message, "error");
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-bg">
        <div className="w-6 h-6 border-2 border-accent border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (isPending || role === 'unassigned' || !role) {
    return (
      <PendingApprovalView
        email={email}
        onRefresh={refreshProfile}
        onSignOut={signOut}
      />
    );
  }

  return (
    <AdminShell
      activeNav={activeNav}
      onNavChange={(navId) => {
        setActiveNav(navId);
      }}
      user={{
        name: email?.split('@')[0] || 'User',
        role: profile?.role ? profile.role.replace('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : 'Loading...',
        avatarInitials: email ? email.charAt(0).toUpperCase() : '?'
      }}
      onLogout={signOut}
      vendorAlertCount={mergeProposals.length}
      isSuperAdmin={role === 'super_admin'}
      allowedNavIds={allowedNavIds}
      isRegionLocked={isRegionLocked}
    >
      {/* ==========================================
          ROUTE RENDERING
          ========================================== */}
      <>
        {/* 1. OVERVIEW SCREEN */}
        {visibleNav === 'overview' && (
          <div className="space-y-6 animate-fade-in text-left">
            {/* Top Greeting Card */}
            <GreetingCard name={name ?? firstName} marketName={currentMarket.name} />

            {/* Alert Banner for flagged duplicate profiles */}
            {mergeProposals.length > 0 && (
              <AlertBanner
                type="warning"
                title="Manual Verification Required"
                subtitle={`Flagged duplicate warning: ${mergeProposals.length} vendor profiles share identifiers.`}
              />
            )}

            {/* SECTION 1 — Live Event Snapshot */}
            {overviewLoading ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-7 gap-3">
                {Array.from({ length: 7 }).map((_, idx) => (
                  <div key={idx} className="bg-white border border-border rounded-xl p-3 sm:p-4 animate-pulse h-[130px] flex flex-col justify-between shadow-xs" />
                ))}
              </div>
            ) : overviewMetrics ? (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-7 gap-3">
                  <div className="bg-white border border-border rounded-xl p-3 sm:p-4 flex flex-col justify-between shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-elevated animate-card-entrance" style={{ animationDelay: '0ms' }}>
                    <div className="flex items-start justify-between mb-2">
                      <div className="bg-emerald-50 text-emerald-600 p-2 rounded-lg border border-emerald-200">
                        <CreditCard className="w-4 h-4" />
                      </div>
                    </div>
                    <div className="text-2xl sm:text-3xl font-bold text-text-primary tracking-tight">
                      <AnimatedNumber value={overviewMetrics.paidVendorCount} />
                    </div>
                    <div className="text-[11px] text-text-secondary uppercase tracking-wider mt-1">Paid Vendors</div>
                    {/* Registered vs pending split indicator */}
                    {overviewMetrics.paidVendorCount > 0 && (
                      <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                        <span className="text-[9px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                          <AnimatedNumber value={overviewMetrics.paidRegisteredCount} /> reg
                        </span>
                        {overviewMetrics.paidPendingCount > 0 && (
                          <span className="text-[9px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                            <AnimatedNumber value={overviewMetrics.paidPendingCount} /> pend
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="bg-white border border-border rounded-xl p-3 sm:p-4 flex flex-col justify-between shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-elevated animate-card-entrance" style={{ animationDelay: '50ms' }}>
                    <div className="flex items-start justify-between mb-2">
                      <div className="bg-amber-500/10 text-amber-600 p-2 rounded-lg">
                        <Footprints className="w-4 h-4" />
                      </div>
                    </div>
                    <div className="text-2xl sm:text-3xl font-bold text-text-primary tracking-tight">
                      {overviewMetrics.walkinEstimateTotal !== null ? (
                        <span><AnimatedNumber value={overviewMetrics.walkinEstimateTotal} />+</span>
                      ) : (
                        <AnimatedNumber value={overviewMetrics.walkinCount} />
                      )}
                    </div>
                    <div className="text-[11px] text-text-secondary uppercase tracking-wider mt-1">
                      {overviewMetrics.walkinEstimateTotal !== null ? 'Walk-ins (Est.)' : 'Walk-ins (Logged)'}
                    </div>
                    <div className="text-[9px] text-text-tertiary mt-1.5 leading-snug">
                      {overviewMetrics.walkinEstimateTotal !== null
                        ? `Profiles logged: ${overviewMetrics.walkinCount} of ${overviewMetrics.walkinEstimateTotal.toLocaleString()}+`
                        : 'No estimate set for this edition'}
                    </div>
                  </div>

                  <div className="bg-white border border-border rounded-xl p-3 sm:p-4 flex flex-col justify-between shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-elevated animate-card-entrance" style={{ animationDelay: '100ms' }}>
                    <div className="flex items-start justify-between mb-2">
                      <div className="bg-accent-soft text-accent p-2 rounded-lg">
                        <ClipboardList className="w-4 h-4" />
                      </div>
                    </div>
                    <div className="text-2xl sm:text-3xl font-bold text-text-primary tracking-tight">
                      <AnimatedNumber value={overviewMetrics.surveyCount} />
                    </div>
                    <div className="text-[11px] text-text-secondary uppercase tracking-wider mt-1">Surveys</div>
                  </div>

                  <div className="bg-white border border-border rounded-xl p-3 sm:p-4 flex flex-col justify-between shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-elevated animate-card-entrance" style={{ animationDelay: '150ms' }}>
                    <div className="flex items-start justify-between mb-2">
                      <div className="bg-purple-500/10 text-purple-600 p-2 rounded-lg">
                        <Users className="w-4 h-4" />
                      </div>
                    </div>
                    <div className="text-[11px] text-text-secondary uppercase tracking-wider mt-1 mb-1">Gender Split</div>
                    {overviewMetrics.genderSplit.femalePct !== null ? (
                      <div className="mt-2">
                        <div className="flex rounded-full overflow-hidden h-1.5 bg-slate-100">
                          <div
                            style={{ width: `${overviewMetrics.genderSplit.femalePct}%` }}
                            className="bg-purple-500 transition-all duration-700"
                          />
                          <div
                            style={{ width: `${overviewMetrics.genderSplit.malePct}%` }}
                            className="bg-accent transition-all duration-700"
                          />
                        </div>
                        <div className="flex justify-between mt-1.5">
                          <span className="text-[11px] text-purple-600 font-semibold">{overviewMetrics.genderSplit.femalePct}% F</span>
                          <span className="text-[11px] text-accent font-semibold">{overviewMetrics.genderSplit.malePct}% M</span>
                        </div>
                      </div>
                    ) : (
                      <div className="text-xs text-text-tertiary">No data</div>
                    )}
                  </div>

                  <div className="bg-white border border-border rounded-xl p-3 sm:p-4 flex flex-col justify-between shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-elevated animate-card-entrance" style={{ animationDelay: '200ms' }}>
                    <div className="flex items-start justify-between mb-2">
                      <div className="bg-emerald-500/10 text-emerald-600 p-2 rounded-lg">
                        <BarChart3 className="w-4 h-4" />
                      </div>
                    </div>
                    <div className="text-2xl sm:text-3xl font-bold text-text-primary tracking-tight">
                      {typeof overviewMetrics.avgVendorAge === 'number' ? (
                        <AnimatedNumber value={overviewMetrics.avgVendorAge} />
                      ) : (
                        overviewMetrics.avgVendorAge || 'N/A'
                      )}
                    </div>
                    <div className="text-[11px] text-text-secondary uppercase tracking-wider mt-1">Avg Age</div>
                  </div>

                  <div className="bg-white border border-border rounded-xl p-3 sm:p-4 flex flex-col justify-between shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-elevated animate-card-entrance" style={{ animationDelay: '250ms' }}>
                    <div className="flex items-start justify-between mb-2">
                      <div className="bg-accent-soft text-accent p-2 rounded-lg">
                        <ArrowUpRight className="w-4 h-4" />
                      </div>
                    </div>
                    <div className="text-2xl sm:text-3xl font-bold text-text-primary tracking-tight">
                      {overviewMetrics.firstTimerPct !== null ? (
                        <AnimatedNumber value={overviewMetrics.firstTimerPct} suffix="%" />
                      ) : 'N/A'}
                    </div>
                    <div className="text-[11px] text-text-secondary uppercase tracking-wider mt-1">First Timers</div>
                  </div>

                  <div className="bg-white border border-border rounded-xl p-3 sm:p-4 flex flex-col justify-between shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-elevated animate-card-entrance" style={{ animationDelay: '300ms' }}>
                    <div className="flex items-start justify-between mb-1">
                      <div className="bg-accent-soft text-accent p-2 rounded-lg">
                        <RotateCcw className="w-4 h-4" />
                      </div>
                    </div>
                    <div className="text-[11px] text-text-secondary uppercase tracking-wider">
                      Retention
                    </div>
                    {overviewMetrics.retentionPct !== null ? (
                      <div className="relative flex items-center justify-center my-1">
                        <svg viewBox="0 0 36 36" className="w-14 h-14 sm:w-16 sm:h-16 -rotate-90">
                          <circle cx="18" cy="18" r="15.9" fill="none"
                            stroke="#f1f5f9" strokeWidth="2.5" />
                          <circle cx="18" cy="18" r="15.9" fill="none"
                            stroke="#1d4ed8" strokeWidth="2.5"
                            strokeDasharray={`${overviewMetrics.retentionPct} ${100 - overviewMetrics.retentionPct}`}
                            strokeLinecap="round" />
                        </svg>
                        <div className="absolute text-center">
                          <div className="text-base sm:text-lg font-bold text-text-primary">
                            <AnimatedNumber value={overviewMetrics.retentionPct} suffix="%" />
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="text-xs text-text-tertiary">No data</div>
                    )}
                  </div>
                </div>

                {/* SECTION 2 — Growth Across Editions */}
                {overviewMetrics.editionGrowth.length > 0 && (
                  <div className="bg-white border border-border rounded-xl p-4 sm:p-6 shadow-xs">
                    <div className="flex items-center gap-2 mb-4 sm:mb-6">
                      <div className="w-1 h-4 bg-accent rounded-full" />
                      <span className="text-xs font-semibold tracking-widest uppercase text-text-secondary">
                        Growth Across Editions
                      </span>
                    </div>
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                      <div>
                        <h5 className="text-[10px] font-semibold text-text-secondary mb-3 uppercase tracking-wider">Vendors per Edition</h5>
                        <ResponsiveContainer width="100%" height={220}>
                          <BarChart data={overviewMetrics.editionGrowth} margin={{ top: 5, right: 10, left: -20, bottom: 0 }}>
                            <defs>
                              <linearGradient id="surveyVendorsGrad" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor="#22c55e" stopOpacity={1} />
                                <stop offset="100%" stopColor="#15803d" stopOpacity={0.85} />
                              </linearGradient>
                              <linearGradient id="paidVendorsGrad" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor="#1d4ed8" stopOpacity={1} />
                                <stop offset="100%" stopColor="#1e40af" stopOpacity={0.85} />
                              </linearGradient>
                            </defs>
                            <CartesianGrid strokeDasharray="3 3" stroke="#e5e9ee" vertical={false} />
                            <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#6b7280' }} axisLine={false} tickLine={false} dy={5} />
                            <YAxis tick={{ fontSize: 10, fill: '#6b7280' }} axisLine={false} tickLine={false} dx={-2} />
                            <Tooltip content={<CustomGrowthTooltip />} cursor={{ fill: 'rgba(29, 78, 216, 0.04)' }} />
                            <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: '11px', color: '#6b7280', paddingTop: '16px' }} />
                            <Bar dataKey="surveyCount" name="Survey Vendors" fill="url(#surveyVendorsGrad)" radius={[4, 4, 0, 0]} />
                            <Bar dataKey="paidCount" name="Paid Vendors" fill="url(#paidVendorsGrad)" radius={[4, 4, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                      <div>
                        <h5 className="text-[10px] font-semibold text-text-secondary mb-3 uppercase tracking-wider">Walk-ins per Edition</h5>
                        <ResponsiveContainer width="100%" height={220}>
                          <BarChart data={overviewMetrics.editionGrowth} margin={{ top: 5, right: 10, left: -20, bottom: 0 }}>
                            <defs>
                              <linearGradient id="walkinsGrad" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor="#f59e0b" stopOpacity={1} />
                                <stop offset="100%" stopColor="#b45309" stopOpacity={0.85} />
                              </linearGradient>
                            </defs>
                            <CartesianGrid strokeDasharray="3 3" stroke="#e5e9ee" vertical={false} />
                            <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#6b7280' }} axisLine={false} tickLine={false} dy={5} />
                            <YAxis tick={{ fontSize: 10, fill: '#6b7280' }} axisLine={false} tickLine={false} dx={-2} />
                            <Tooltip content={<CustomGrowthTooltip />} cursor={{ fill: 'rgba(29, 78, 216, 0.04)' }} />
                            <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: '11px', color: '#6b7280', paddingTop: '16px' }} />
                            <Bar dataKey="walkinDisplay" name="Walk-ins" fill="url(#walkinsGrad)" radius={[4, 4, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                    <div className="mt-6">
                      <h5 className="text-[10px] font-semibold text-text-secondary mb-3 uppercase tracking-wider">New vs Returning Vendors per Edition</h5>
                      <ResponsiveContainer width="100%" height={220}>
                        <BarChart data={overviewMetrics.editionGrowth} margin={{ top: 5, right: 10, left: -20, bottom: 0 }}>
                          <defs>
                            <linearGradient id="firstTimerGrad" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#22c55e" stopOpacity={1} />
                              <stop offset="100%" stopColor="#15803d" stopOpacity={0.85} />
                            </linearGradient>
                            <linearGradient id="returningGrad" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#38bdf8" stopOpacity={1} />
                              <stop offset="100%" stopColor="#1d4ed8" stopOpacity={0.85} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e5e9ee" vertical={false} />
                          <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#6b7280' }} axisLine={false} tickLine={false} dy={5} />
                          <YAxis tick={{ fontSize: 10, fill: '#6b7280' }} axisLine={false} tickLine={false} dx={-2} />
                          <Tooltip content={<CustomGrowthTooltip />} cursor={{ fill: 'rgba(29, 78, 216, 0.04)' }} />
                          <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: '11px', color: '#64748b', paddingTop: '16px' }} />
                          <Bar dataKey="firstTimers" name="First Timers" stackId="a" fill="url(#firstTimerGrad)" />
                          <Bar dataKey="returning" name="Returning" stackId="a" fill="url(#returningGrad)" radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}

                {/* SECTION 3 — Business Sectors */}
                {overviewMetrics.sectors.length > 0 && (
                  <div className="bg-white border border-border rounded-xl p-4 sm:p-6 shadow-xs">
                    <div className="flex items-center gap-2 mb-4 sm:mb-6">
                      <div className="w-1 h-4 bg-accent rounded-full" />
                      <span className="text-xs font-semibold tracking-widest uppercase text-text-secondary">
                        Business Sectors
                      </span>
                    </div>
                    <div className="space-y-3 pt-1">
                      {overviewMetrics.sectors.map((sector) => (
                        <div key={sector.name} className="flex items-center gap-3 mb-3">
                          <span className="text-xs text-text-secondary w-24 shrink-0 truncate">
                            {sector.name}
                          </span>
                          <div className="flex-1 bg-slate-100 rounded-full h-1.5 overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all duration-700"
                              style={{
                                width: `${sector.pct}%`,
                                background: `linear-gradient(90deg, #1d4ed8, #38bdf8)`
                              }}
                            />
                          </div>
                          <span className="text-xs font-semibold text-text-primary w-8 text-right shrink-0">
                            {sector.pct}%
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* SECTION 4 — Impact Story */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4">
                  <div className="bg-white border border-border rounded-xl p-3 sm:p-5 flex flex-col justify-between shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-elevated animate-card-entrance" style={{ animationDelay: '0ms' }}>
                    <div className="text-[11px] text-text-secondary uppercase tracking-wider mb-2">Business Growth</div>
                    <div className="text-2xl sm:text-3xl font-bold text-emerald-600">
                      {overviewMetrics.businessGrowthPct !== null ? (
                        <AnimatedNumber value={overviewMetrics.businessGrowthPct} suffix="%" />
                      ) : 'N/A'}
                    </div>
                    <div className="text-[11px] text-text-tertiary mt-1">Reported improvement</div>
                  </div>
                  <div className="bg-white border border-border rounded-xl p-3 sm:p-5 flex flex-col justify-between shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-elevated animate-card-entrance" style={{ animationDelay: '50ms' }}>
                    <div className="text-[11px] text-text-secondary uppercase tracking-wider mb-2">Total Employees</div>
                    <div className="text-2xl sm:text-3xl font-bold text-text-primary">
                      <AnimatedNumber value={overviewMetrics.totalEmployees} />
                    </div>
                    <div className="text-[11px] text-text-tertiary mt-1">Across all vendors</div>
                  </div>
                  <div className="bg-white border border-border rounded-xl p-3 sm:p-5 flex flex-col justify-between shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-elevated animate-card-entrance" style={{ animationDelay: '100ms' }}>
                    <div className="text-[11px] text-text-secondary uppercase tracking-wider mb-2">Top Benefit</div>
                    <div className="text-sm sm:text-base font-bold text-text-primary line-clamp-2 break-words">
                      {overviewMetrics.topBenefit}
                    </div>
                    <div className="text-[11px] text-text-tertiary mt-1">Most cited</div>
                  </div>
                  <div className="bg-white border border-border rounded-xl p-3 sm:p-5 flex flex-col justify-between shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-elevated animate-card-entrance" style={{ animationDelay: '150ms' }}>
                    <div className="text-[11px] text-text-secondary uppercase tracking-wider mb-2">Top Challenge</div>
                    <div className="text-sm sm:text-base font-bold text-text-primary line-clamp-2 break-words">
                      {overviewMetrics.topChallenge}
                    </div>
                    <div className="text-[11px] text-text-tertiary mt-1">Most cited</div>
                  </div>
                  <div className="bg-white border border-border rounded-xl p-3 sm:p-5 flex flex-col justify-between shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-elevated animate-card-entrance" style={{ animationDelay: '200ms' }}>
                    <div className="text-[11px] text-text-secondary uppercase tracking-wider mb-2">Digital Presence</div>
                    <div className="text-2xl sm:text-3xl font-bold text-accent">
                      {overviewMetrics.digitalPresencePct !== null ? (
                        <AnimatedNumber value={overviewMetrics.digitalPresencePct} suffix="%" />
                      ) : 'N/A'}
                    </div>
                    <div className="text-[11px] text-text-tertiary mt-1">Active social media</div>
                  </div>
                  <div className="bg-white border border-border rounded-xl p-3 sm:p-5 flex flex-col justify-between shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-elevated animate-card-entrance" style={{ animationDelay: '250ms' }}>
                    <div className="text-[11px] text-text-secondary uppercase tracking-wider mb-2">Online Sales</div>
                    <div className="text-2xl sm:text-3xl font-bold text-amber-600">
                      {overviewMetrics.onlineSalesPct !== null ? (
                        <AnimatedNumber value={overviewMetrics.onlineSalesPct} suffix="%" />
                      ) : 'N/A'}
                    </div>
                    <div className="text-[11px] text-text-tertiary mt-1">Online sales active</div>
                  </div>
                </div>
              </>
            ) : (
              <div className="text-center py-12 text-text-tertiary text-xs">
                Select an edition or region to load overview metrics.
              </div>
            )}
          </div>
        )}

        {/* 2. VENDORS REGISTRY SCREEN */}
        {visibleNav === 'vendors' && (
          <div className="space-y-5 animate-fade-in text-left">
            <div>
              <h1 className="text-xl font-bold tracking-tight text-text-primary">Vendors Directory</h1>
              <p className="text-xs text-text-secondary mt-0.5">Detailed database list of registered vendors.</p>
            </div>

            {/* Shared filters row */}
            <FilterBar
              filters={filters}
              onFiltersChange={(updates) => setFilters(prev => ({ ...prev, ...updates }))}
              editions={editions}
              businessTypes={BUSINESS_TYPES}
              onClearFilters={() => setFilters({
                region: 'All',
                editionId: 'All',
                gender: 'All',
                statuses: [],
                minAge: '',
                maxAge: '',
                businessType: 'All',
                registrationType: 'All',
                ratingFilter: 'All'
              })}
            />

            {error && (
              <div className="bg-red-soft border border-red/20 text-red rounded-lg p-5">
                <div className="font-bold text-sm">Error Loading Vendors</div>
                <div className="text-xs mt-1">{error}</div>
              </div>
            )}

            {loadingVendors && !error && (
              <div className="flex flex-col items-center justify-center p-12 bg-white border border-border rounded-xl shadow-xs">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-accent"></div>
                <div className="text-xs text-text-secondary mt-3">Fetching live vendor directory...</div>
              </div>
            )}

            {!loadingVendors && !error && (
              <VendorTable
                vendors={filteredVendors}
                selectedVendorIds={selectedVendorIds}
                onSelectVendor={(id, selected) => {
                  if (selected) {
                    setSelectedVendorIds([...selectedVendorIds, id]);
                  } else {
                    setSelectedVendorIds(selectedVendorIds.filter(x => x !== id));
                  }
                }}
                onSelectAll={(selected) => {
                  setSelectedVendorIds(selected ? filteredVendors.map(v => v.id) : []);
                }}
                onRowClick={(v) => {
                  setSelectedVendorId(v.id);
                  setIsDetailOpen(true);
                }}
                searchTerm={vendorSearch}
                onSearchChange={setVendorSearch}
                onDelete={handleDeleteVendor}
                onRateVendor={(v) => {
                  setVendorToRate(v);
                  setIsRatingModalOpen(true);
                }}
                onBulkRate={() => {
                  setIsBulkRatingModalOpen(true);
                }}
                onOpenExport={() => {
                  setIsExportModalOpen(true);
                }}
                isAdmin={canManageVendors}
                showSurveyData={role === 'super_admin'}
                canCopyPhone={role === 'super_admin'}
              />
            )}
          </div>
        )}

        {/* 2b. RATINGS & EXPORT SCREEN */}
        {visibleNav === 'ratings' && (
          <VendorRatingsView
            vendors={vendors}
            activeEdition={activeEdition}
            activeRegion={activeRegion}
            editions={ctxEditions}
            regions={ctxRegions}
            isAdmin={canManageRatings}
            onRateVendor={(v) => {
              setVendorToRate(v);
              setIsRatingModalOpen(true);
            }}
            onBulkRate={(selectedIds) => {
              setSelectedVendorIds(selectedIds);
              setIsBulkRatingModalOpen(true);
            }}
            onOpenExport={() => {
              setIsExportModalOpen(true);
            }}
            onRowClick={(v) => {
              setSelectedVendorId(v.id);
              setIsDetailOpen(true);
            }}
            onEditionAverageChange={(vendorId, avg, weeks) => {
              setVendors((prev) =>
                prev.map((vendor) =>
                  vendor.id === vendorId
                    ? { ...vendor, editionAvgRating: avg, editionWeeksRated: weeks }
                    : vendor
                )
              );
            }}
          />
        )}

        {/* 3. WALK-INS LIST SCREEN */}
        {visibleNav === 'walkins' && (() => {
          const filteredWalkins = walkins.filter(w => {
            const walkinRegionVal = (w as any).region || 'Kampala';
            if (walkinRegionFilter !== 'All' && walkinRegionVal !== walkinRegionFilter) return false;

            const walkinEditionVal = (w as any).editionId || 'may-2026';
            if (walkinEditionFilter !== 'All' && walkinEditionVal !== walkinEditionFilter) return false;

            if (walkinBusinessTypeFilter !== 'All' && (w as any).business_type !== walkinBusinessTypeFilter) return false;

            if (walkinMinAgeFilter !== '' && w.age < walkinMinAgeFilter) return false;
            if (walkinMaxAgeFilter !== '' && w.age > walkinMaxAgeFilter) return false;

            return true;
          });

          return (
            <div className="space-y-5 animate-fade-in text-left">
              <div className="flex justify-between items-center">
                <div>
                  <h1 className="text-xl font-bold tracking-tight text-text-primary">Walk-in Traffic Logs</h1>
                  <p className="text-xs text-text-secondary mt-0.5">Logs of customer walk-ins entered during market days.</p>
                </div>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    setActiveNav('quick-entry');
                    setQuickEntryTab('walkin');
                  }}
                >
                  <Plus className="w-4 h-4 text-white" />
                  <span>Register Walk-in Guest</span>
                </Button>
              </div>

              {/* Walk-ins Filter Bar */}
              <div className="bg-white border border-border rounded-xl shadow-xs p-4 flex flex-wrap gap-4 items-end text-xs select-none">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-text-tertiary uppercase tracking-wider block">Region</label>
                  <select
                    value={walkinRegionFilter}
                    onChange={(e) => setWalkinRegionFilter(e.target.value)}
                    className="bg-white border border-border text-text-primary text-xs rounded-md px-3 py-2 cursor-pointer outline-none focus:border-accent appearance-none bg-[url('data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2020%2020%22%20fill%3D%22none%22%3E%3Cpath%20d%3D%22M7%209l3%203%203-3%22%20stroke%3D%22%238b949e%22%20stroke-width%3D%221.5%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%2F%3E%3C%2Fsvg%3E')] bg-[right_10px_center] bg-no-repeat pr-8 min-w-[120px]"
                  >
                    <option value="All">All Regions</option>
                    {regions.map(r => <option key={r} value={r}>{r}</option>)}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-text-tertiary uppercase tracking-wider block">Edition</label>
                  <select
                    value={walkinEditionFilter}
                    onChange={(e) => setWalkinEditionFilter(e.target.value)}
                    className="bg-white border border-border text-text-primary text-xs rounded-md px-3 py-2 cursor-pointer outline-none focus:border-accent appearance-none bg-[url('data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2020%2020%22%20fill%3D%22none%22%3E%3Cpath%20d%3D%22M7%209l3%203%203-3%22%20stroke%3D%22%238b949e%22%20stroke-width%3D%221.5%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%2F%3E%3C%2Fsvg%3E')] bg-[right_10px_center] bg-no-repeat pr-8 min-w-[140px]"
                  >
                    <option value="All">All Editions</option>
                    {editions.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-text-tertiary uppercase tracking-wider block">Age Range</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      placeholder="Min"
                      value={walkinMinAgeFilter}
                      onChange={(e) => setWalkinMinAgeFilter(e.target.value ? parseInt(e.target.value) : '')}
                      className="w-16 bg-white border border-border rounded-md px-2.5 py-1.5 text-text-primary text-xs outline-none focus:border-accent"
                    />
                    <span className="text-text-tertiary font-bold">—</span>
                    <input
                      type="number"
                      placeholder="Max"
                      value={walkinMaxAgeFilter}
                      onChange={(e) => setWalkinMaxAgeFilter(e.target.value ? parseInt(e.target.value) : '')}
                      className="w-16 bg-white border border-border rounded-md px-2.5 py-1.5 text-text-primary text-xs outline-none focus:border-accent"
                    />
                  </div>
                </div>

                {(walkinRegionFilter !== 'All' || walkinEditionFilter !== 'All' || walkinMinAgeFilter !== '' || walkinMaxAgeFilter !== '') && (
                  <button
                    onClick={() => {
                      setWalkinRegionFilter('All');
                      setWalkinEditionFilter('All');
                      setWalkinBusinessTypeFilter('All');
                      setWalkinMinAgeFilter('');
                      setWalkinMaxAgeFilter('');
                    }}
                    className="text-text-secondary hover:text-red transition-colors font-semibold py-2 flex items-center gap-1 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Clear Filters</span>
                  </button>
                )}
              </div>

              <div className="bg-white border border-border rounded-xl shadow-xs overflow-x-auto">
                <table className="w-full min-w-[720px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-border">
                      <th className="p-3.5 text-[10px] font-bold text-text-tertiary uppercase tracking-wider">Full Name</th>
                      <th className="p-3.5 text-[10px] font-bold text-text-tertiary uppercase tracking-wider">Phone</th>
                      <th className="p-3.5 text-[10px] font-bold text-text-tertiary uppercase tracking-wider">Business Type</th>
                      <th className="p-3.5 text-[10px] font-bold text-text-tertiary uppercase tracking-wider text-center">Age</th>
                      <th className="p-3.5 text-[10px] font-bold text-text-tertiary uppercase tracking-wider">Recorded At</th>
                      <th className="p-3.5 text-[10px] font-bold text-text-tertiary uppercase tracking-wider text-center w-[60px]">Del</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40 text-xs">
                    {filteredWalkins.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="p-8 text-center text-text-tertiary font-medium">
                          No walk-in logs found. Try registering a new walk-in guest above.
                        </td>
                      </tr>
                    ) : (
                      filteredWalkins.map((w) => (
                        <tr key={w.id} className="hover:bg-sky-50/50">
                          <td className="p-3.5">
                            <span className="block font-bold text-text-primary">{w.full_name}</span>
                          </td>
                          <td className="p-3.5 text-text-secondary font-medium">{w.phone || '—'}</td>
                          <td className="p-3.5 text-text-secondary font-semibold">{w.business_type || '—'}</td>
                          <td className="p-3.5 text-center">
                            <Badge variant="neutral" size="sm" className="font-bold">{w.age}</Badge>
                          </td>
                          <td className="p-3.5 text-text-secondary font-medium">{w.date}</td>
                          <td className="p-3.5 text-center">
                            <button
                              onClick={() => handleDeleteWalkin(w.id)}
                              disabled={!canManageWalkins}
                              title="Delete walk-in"
                              className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-gray-500 hover:text-red-400 hover:bg-red-500/10 border border-transparent hover:border-red-500/20 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })()}

        {/* 3.5 PAID VENDORS */}
        {visibleNav === 'paid-vendors' && (
          <div className="space-y-5 animate-fade-in text-left">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-2">
                {showIncompleteVendors && (
                  <button
                    onClick={() => setShowIncompleteVendors(false)}
                    className="flex items-center gap-1 text-xs text-gray-400 hover:text-white transition-colors font-medium mr-1"
                  >
                    <ChevronRight className="w-4 h-4 rotate-180" /> Back
                  </button>
                )}
                <div className="w-1.5 h-5 bg-accent rounded-full" />
                <div>
                  <h1 className="text-xl font-bold tracking-tight text-text-primary">
                    {showIncompleteVendors ? 'Incomplete Vendors' : 'Paid Vendors'}
                  </h1>
                  <p className="text-xs text-text-secondary mt-0.5">
                    {showIncompleteVendors
                      ? 'CSV-imported vendors with missing profile details.'
                      : 'Vendor registration and payment tracking per edition.'}
                  </p>
                </div>
              </div>
              {!showIncompleteVendors && (
                <div className="flex items-center gap-2">
                  {/* Incomplete vendors button */}
                  <button
                    onClick={() => setShowIncompleteVendors(true)}
                    className="flex items-center gap-2 text-xs font-bold text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200 px-3 py-2 rounded-lg transition-colors cursor-pointer"
                  >
                    <Users className="w-3.5 h-3.5" />
                    Incomplete Vendors
                  </button>
                  {/* Sync survey vendors to paid button */}
                  <button
                    onClick={() => setIsSyncVendorsModalOpen(true)}
                    disabled={!activeEdition}
                    title={!activeEdition ? 'Select an edition first' : 'Treat surveyed vendors as paid vendors for this edition'}
                    className="flex items-center gap-2 text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 disabled:opacity-40 disabled:cursor-not-allowed px-3 py-2 rounded-lg transition-colors cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Sync Survey Vendors
                  </button>
                  {/* CSV Import button */}
                  <button
                    onClick={() => setIsCsvImportModalOpen(true)}
                    disabled={!activeEdition}
                    title={!activeEdition ? 'Select an edition first' : 'Import paid vendor list from CSV'}
                    className="flex items-center gap-2 text-xs font-bold text-white bg-accent hover:bg-accent-hover disabled:opacity-40 disabled:cursor-not-allowed px-3 py-2 rounded-lg transition-colors cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    CSV Import
                  </button>
                  {/* Import History button */}
                  <button
                    onClick={() => setIsImportHistoryOpen(true)}
                    className="flex items-center gap-2 text-xs font-bold text-text-secondary bg-white hover:bg-slate-50 border border-border px-3 py-2 rounded-lg transition-colors cursor-pointer"
                  >
                    <History className="w-3.5 h-3.5" />
                    History
                  </button>
                </div>
              )}
            </div>

            {/* Toggle: show incomplete vendors panel OR main paid vendor view */}
            {showIncompleteVendors ? (
              <IncompleteVendorsPanel
                onBack={() => setShowIncompleteVendors(false)}
                onFillDetails={(vendor) => {
                  setSelectedVendorForChoice(vendor);
                  setIsChoiceModalOpen(true);
                }}
              />
            ) : (
              <>
                {!activeEdition ? (
                  <div className="bg-white border border-border rounded-xl p-12 text-center select-none shadow-xs">
                    <CreditCard className="w-10 h-10 text-text-tertiary mx-auto mb-3" />
                    <p className="text-sm text-text-primary font-semibold">Select an edition to view paid vendors</p>
                  </div>
                ) : (
                  <>
                    {/* Live Count Cards */}
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
                      <div className="bg-white border border-border rounded-xl p-3 sm:p-5 flex flex-col justify-between shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-elevated animate-card-entrance" style={{ animationDelay: '0ms' }}>
                        <div className="flex items-start justify-between mb-3">
                          <div className="bg-emerald-50 text-emerald-600 p-2.5 rounded-lg border border-emerald-200">
                            <CreditCard className="w-5 h-5" />
                          </div>
                          <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full uppercase tracking-wider">Confirmed</span>
                        </div>
                        <div className="text-3xl font-bold text-text-primary tracking-tight">
                          <AnimatedNumber value={paidVendorCounts.paid} />
                        </div>
                        <div className="text-xs text-text-secondary uppercase tracking-wider mt-1">Paid Vendors</div>
                      </div>

                      <div className="bg-white border border-border rounded-xl p-3 sm:p-5 flex flex-col justify-between shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-elevated animate-card-entrance" style={{ animationDelay: '60ms' }}>
                        <div className="flex items-start justify-between mb-3">
                          <div className="bg-amber-50 text-amber-600 p-2.5 rounded-lg border border-amber-200">
                            <AlertTriangle className="w-5 h-5" />
                          </div>
                          <span className="text-[10px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full uppercase tracking-wider">Pending</span>
                        </div>
                        <div className="text-3xl font-bold text-text-primary tracking-tight">
                          <AnimatedNumber value={paidVendorCounts.unpaid} />
                        </div>
                        <div className="text-xs text-text-secondary uppercase tracking-wider mt-1">Pending / Unpaid</div>
                      </div>

                      <div className="bg-white border border-border rounded-xl p-3 sm:p-5 flex flex-col justify-between shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-elevated animate-card-entrance" style={{ animationDelay: '120ms' }}>
                        <div className="flex items-start justify-between mb-3">
                          <div className="bg-accent-soft text-accent p-2.5 rounded-lg border border-accent/20">
                            <TrendingUp className="w-5 h-5" />
                          </div>
                          <span className="text-[10px] font-semibold text-accent bg-accent-soft border border-accent/20 px-2 py-0.5 rounded-full uppercase tracking-wider">Collection</span>
                        </div>
                        <div className="text-3xl font-bold text-text-primary tracking-tight">
                          UGX <AnimatedNumber value={paidVendorCounts.revenue} />
                        </div>
                        <div className="text-xs text-text-secondary uppercase tracking-wider mt-1">Total Revenue</div>
                      </div>

                      {(() => {
                        const paidRegistered = paidVendors.filter(
                          (pv) => pv.payment_status === 'paid' && pv.hasFormData && hasGateDayTicket(pv, gateDayId)
                        );
                        const confirmed = paidRegistered.filter(pv => isEnteredForGateDay(pv, gateDayId)).length;
                        const gateDay = gateDayId === 'all' ? null : editionDays.find(d => d.id === gateDayId) || null;
                        return (
                          <div className="bg-white border border-emerald-200 rounded-xl p-3 sm:p-5 flex flex-col justify-between shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-elevated animate-card-entrance" style={{ animationDelay: '180ms' }}>
                            <div className="flex items-start justify-between mb-3">
                              <div className="bg-emerald-50 text-emerald-600 p-2.5 rounded-lg border border-emerald-200">
                                <DoorOpen className="w-5 h-5" />
                              </div>
                              <span className="flex items-center gap-1 text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full uppercase tracking-wider">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                {gateDay ? dayLabel(gateDay) : 'Live'}
                              </span>
                            </div>
                            <div className="text-3xl font-bold text-text-primary tracking-tight">
                              <AnimatedNumber value={confirmed} />
                              <span className="text-lg text-text-tertiary font-semibold"> / {paidRegistered.length}</span>
                            </div>
                            <div className="text-xs text-emerald-700 uppercase tracking-wider mt-1 font-semibold">
                              Checked In{gateDay ? ` · ${dayLabel(gateDay)}` : ''}
                            </div>
                          </div>
                        );
                      })()}
                    </div>

                    {/* Sticky search & sort — stays in reach while scrolling deep in the list.
                        Search only drives the quick mark-entry dropdown; it never filters rows,
                        so the list and scroll position you were working through stay put. */}
                    <div className="sticky top-0 z-20 bg-white border border-border rounded-xl shadow-xs px-3.5 py-2.5 flex items-center gap-2">
                      <div className="relative flex-1 min-w-0" ref={paidVendorSearchWrapRef}>
                        <Search className="w-3.5 h-3.5 text-text-tertiary absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          ref={paidVendorSearchInputRef}
                          type="text"
                          value={paidVendorSearch}
                          onChange={e => {
                            setPaidVendorSearch(e.target.value);
                            setShowPaidVendorDropdown(true);
                          }}
                          onFocus={() => { if (paidVendorMatches.length > 0) setShowPaidVendorDropdown(true); }}
                          onKeyDown={e => {
                            if (e.key === 'Enter' && paidVendorMatches.length > 0) {
                              e.preventDefault();
                              if (canManagePaidVendors) handleMarkVendorFromSearch(paidVendorMatches[0]);
                            } else if (e.key === 'Escape') {
                              setShowPaidVendorDropdown(false);
                              setPaidVendorSearch('');
                            }
                          }}
                          placeholder="Search ticket #, business or vendor name… (Enter marks the top match)"
                          className="w-full bg-white border border-border rounded-lg pl-9 pr-3 py-2 text-xs text-text-primary placeholder-text-tertiary focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent transition-colors"
                        />
                        {showPaidVendorDropdown && paidVendorMatches.length > 0 && (
                          <div className="absolute z-30 left-0 right-0 mt-1 bg-white border border-border rounded-lg shadow-elevated overflow-hidden text-left">
                            {paidVendorMatches.map((m) => {
                              const dayTicket = gateTicketFor(m, gateDayId);
                              const matchDay = gateDayId === 'all' ? null : editionDays.find((d) => d.id === gateDayId) || null;
                              const isConfirmed = gateDayId !== 'all' ? !!dayTicket?.check_in_time : !!m.check_in_time;
                              const code = dayTicket ? normalizeTicketCode(dayTicket.ticket_code) : m.ticket_number;
                              return (
                                <div
                                  key={m.id}
                                  role="button"
                                  tabIndex={0}
                                  onClick={() => handleJumpToVendorRow(m)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault();
                                      handleJumpToVendorRow(m);
                                    }
                                  }}
                                  title="Jump to this vendor's row"
                                  className="flex items-center justify-between gap-3 px-3 py-2 border-b border-border/50 last:border-b-0 cursor-pointer hover:bg-accent-soft/60 transition-colors outline-none focus:bg-accent-soft/60"
                                >
                                  <span className="min-w-0">
                                    <span className="block text-xs font-semibold text-text-primary truncate">
                                      {m.business_name || m.contact_name || '—'}
                                    </span>
                                    <span className="block text-[10px] text-text-tertiary font-mono mt-0.5 truncate">
                                      {m.contact_name || '—'}{code ? ` · #${code}` : ''}{matchDay ? ` · ${dayLabel(matchDay)}` : ''}
                                    </span>
                                  </span>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (!canManagePaidVendors) return;
                                      isConfirmed ? handleUnmarkVendorFromSearch(m) : handleMarkVendorFromSearch(m);
                                    }}
                                    disabled={!canManagePaidVendors}
                                    title={isConfirmed ? 'Undo entry for this vendor' : `Confirm this vendor has entered the venue${matchDay ? ` (${dayLabel(matchDay)})` : ''}`}
                                    className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold border transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed ${
                                      isConfirmed
                                        ? 'bg-white text-text-secondary border-border hover:border-red-300 hover:text-red-600 hover:bg-red-50'
                                        : 'text-text-secondary bg-white border-border hover:border-emerald-300 hover:text-emerald-700 hover:bg-emerald-50'
                                    }`}
                                  >
                                    {isConfirmed ? (
                                      <ShieldCheck className="w-3 h-3" />
                                    ) : (
                                      <DoorOpen className="w-3 h-3" />
                                    )}
                                    {isConfirmed ? 'Undo' : 'Mark Entry'}
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                      {gateEntry.pendingCount > 0 && (
                        <button
                          type="button"
                          onClick={gateEntry.retryNow}
                          title={`${gateEntry.pendingCount} entry mark${gateEntry.pendingCount === 1 ? '' : 's'} saved on this device and syncing. Click to retry now.`}
                          className="shrink-0 inline-flex items-center gap-1.5 text-[11px] font-bold px-3 py-2 rounded-lg border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${gateEntry.syncing ? 'animate-spin' : ''}`} />
                          {gateEntry.pendingCount} to sync
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setPaidVendorTicketSort(s => s === 'none' ? 'asc' : s === 'asc' ? 'desc' : 'none')}
                        title="Sort rows by ticket number"
                        className={`shrink-0 inline-flex items-center gap-1.5 text-[11px] font-bold px-3 py-2 rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                          paidVendorTicketSort === 'none'
                            ? 'bg-white border-border text-text-secondary hover:text-text-primary hover:border-border-light'
                            : 'bg-accent-soft border-accent text-accent'
                        }`}
                      >
                        <ArrowUpDown className="w-3.5 h-3.5" />
                        {paidVendorTicketSort === 'none' ? 'Ticket #' : paidVendorTicketSort === 'asc' ? 'Ticket # ↑' : 'Ticket # ↓'}
                      </button>
                    </div>

                    {/* Paid Vendors — Two-tab view: Registered / Not Yet Registered */}
                    <div className="bg-white border border-border rounded-xl overflow-hidden shadow-xs">
                      {/* Tab header */}
                      <div className="p-4 border-b border-border bg-slate-50/50 space-y-3">
                        {/* Combined total headline */}
                        <div className="flex items-center justify-between flex-wrap gap-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <div className="w-1 h-3.5 bg-accent rounded-full" />
                            <span className="text-xs font-bold text-text-primary">
                              {paidVendorCounts.paid} Paid Vendor{paidVendorCounts.paid !== 1 ? 's' : ''}
                            </span>
                            {paidVendorCounts.paid > 0 && (
                              <span className="text-[10px] text-text-tertiary">
                                — {paidVendors.filter(pv => pv.payment_status === 'paid' && pv.hasFormData).length} registered
                                {' / '}
                                {paidVendors.filter(pv => pv.payment_status === 'paid' && !pv.hasFormData).length} not yet registered
                              </span>
                            )}
                          </div>
                        </div>
                        {/* Tab pills + day switcher: day buttons sit on the right and lead the gate workflow */}
                        <div className="flex items-center justify-between gap-3 flex-wrap">
                          <div className="flex items-center gap-2 flex-wrap">
                            <button
                              onClick={() => setPaidVendorTab('registered')}
                              className={`flex items-center gap-1.5 text-[11px] font-bold px-3 py-1.5 rounded-lg border transition-colors cursor-pointer ${paidVendorTab === 'registered'
                                  ? 'bg-accent-soft border-accent text-accent'
                                  : 'bg-white border-border text-text-secondary hover:text-text-primary hover:border-border-light'
                                }`}
                            >
                              <span className="w-1.5 h-1.5 rounded-full bg-accent shrink-0" />
                              Registered ({paidVendors.filter(pv => pv.payment_status === 'paid' && pv.hasFormData).length})
                            </button>
                            <button
                              onClick={() => setPaidVendorTab('pending')}
                              className={`flex items-center gap-1.5 text-[11px] font-bold px-3 py-1.5 rounded-lg border transition-colors cursor-pointer ${paidVendorTab === 'pending'
                                  ? 'bg-amber-50 border-amber-300 text-amber-700'
                                  : 'bg-white border-border text-text-secondary hover:text-text-primary hover:border-border-light'
                                }`}
                            >
                              <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
                              Not Yet Registered ({paidVendors.filter(pv => pv.payment_status === 'paid' && !pv.hasFormData).length})
                            </button>
                          </div>
                          {/* Day switcher — scopes the gate list to vendors who paid for that day */}
                          {paidVendorTab === 'registered' && editionDays.length > 1 && (
                            <div className="flex items-center gap-2 flex-wrap ml-auto">
                              <span className="flex items-center gap-1 text-[10px] font-semibold text-text-tertiary uppercase tracking-widest">
                                <CalendarDays className="w-3.5 h-3.5" />
                                Gate day
                              </span>
                              {sortDays(editionDays).map((day) => {
                                const active = gateDayId === day.id;
                                const isToday = isTicketDayToday(day);
                                const dayCount = paidVendors.filter(
                                  (pv) => pv.payment_status === 'paid' && pv.hasFormData && hasGateDayTicket(pv, day.id)
                                ).length;
                                return (
                                  <button
                                    key={day.id}
                                    onClick={() => setGateDayId(day.id)}
                                    aria-pressed={active}
                                    title={`${dayDateLabel(day)}${isToday ? ' — today' : ''}`}
                                    className={`flex flex-col items-start gap-1 px-4 py-2 rounded-xl border-2 transition-all cursor-pointer ${active
                                        ? 'bg-accent border-accent text-white shadow-sm'
                                        : 'bg-white border-border text-text-secondary hover:text-text-primary hover:border-accent/40 hover:shadow-xs'
                                      }`}
                                  >
                                    <span className="flex items-center gap-1.5 text-sm font-bold leading-none">
                                      {isToday && (
                                        <span className={`w-2 h-2 rounded-full shrink-0 ${active ? 'bg-white' : 'bg-emerald-500'}`} />
                                      )}
                                      {dayLabel(day)}
                                    </span>
                                    <span className={`text-[10px] font-semibold leading-none ${active ? 'text-white/80' : 'text-text-tertiary'}`}>
                                      {isToday ? 'Today · ' : ''}{dayCount} vendor{dayCount === 1 ? '' : 's'}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                        {/* Gate entry filter — only meaningful for registered vendors (they hold tickets) */}
                        {paidVendorTab === 'registered' && (() => {
                          const registered = paidVendors.filter(
                            (pv) => pv.payment_status === 'paid' && pv.hasFormData && hasGateDayTicket(pv, gateDayId)
                          );
                          const confirmedCount = registered.filter(pv => isEnteredForGateDay(pv, gateDayId)).length;
                          const awaitingCount = registered.length - confirmedCount;
                          const pill = 'flex items-center gap-1.5 text-[11px] font-bold px-3 py-1.5 rounded-lg border transition-colors cursor-pointer';
                          return (
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-[10px] font-semibold text-text-tertiary uppercase tracking-widest">Gate Entry</span>
                              <button
                                onClick={() => setPaidVendorEntryFilter('all')}
                                className={`${pill} ${paidVendorEntryFilter === 'all'
                                    ? 'bg-accent-soft border-accent text-accent'
                                    : 'bg-white border-border text-text-secondary hover:text-text-primary hover:border-border-light'
                                  }`}
                              >
                                All ({registered.length})
                              </button>
                              <button
                                onClick={() => setPaidVendorEntryFilter('confirmed')}
                                className={`${pill} ${paidVendorEntryFilter === 'confirmed'
                                    ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                                    : 'bg-white border-border text-text-secondary hover:text-text-primary hover:border-border-light'
                                  }`}
                              >
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                                Confirmed ({confirmedCount})
                              </button>
                              <button
                                onClick={() => setPaidVendorEntryFilter('awaiting')}
                                className={`${pill} ${paidVendorEntryFilter === 'awaiting'
                                    ? 'bg-slate-100 border-slate-300 text-slate-700'
                                    : 'bg-white border-border text-text-secondary hover:text-text-primary hover:border-border-light'
                                  }`}
                              >
                                <span className="w-1.5 h-1.5 rounded-full bg-slate-400 shrink-0" />
                                Awaiting ({awaitingCount})
                              </button>
                            </div>
                          );
                        })()}
                        {/* Business category filter — narrows both tabs by vendor category */}
                        {(() => {
                          // Pool reflects the current tab + gate-entry view, so counts are what you'd actually see.
                          const catPool = paidVendors.filter(pv => {
                            if (pv.payment_status !== 'paid') return false;
                            if (paidVendorTab === 'registered' ? !pv.hasFormData : pv.hasFormData) return false;
                            if (paidVendorTab === 'registered') {
                              if (!hasGateDayTicket(pv, gateDayId)) return false;
                              const entered = isEnteredForGateDay(pv, gateDayId);
                              if (paidVendorEntryFilter === 'confirmed' && !entered) return false;
                              if (paidVendorEntryFilter === 'awaiting' && entered) return false;
                            }
                            return true;
                          });
                          const counts: Record<string, number> = {};
                          catPool.forEach(pv => {
                            const key = (pv.category || '').trim();
                            if (!key) return;
                            counts[key] = (counts[key] || 0) + 1;
                          });
                          const categories = Object.keys(counts).sort((a, b) => a.localeCompare(b));
                          if (categories.length === 0) return null;
                          const selectedCount = paidVendorCategoryFilter === 'All'
                            ? catPool.length
                            : (counts[paidVendorCategoryFilter] || 0);
                          return (
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="flex items-center gap-1 text-[10px] font-semibold text-text-tertiary uppercase tracking-widest">
                                <Tag className="w-3 h-3" />
                                Category
                              </span>
                              <select
                                value={paidVendorCategoryFilter}
                                onChange={(e) => setPaidVendorCategoryFilter(e.target.value)}
                                className="bg-white border border-border text-text-primary text-xs rounded-md px-3 py-1.5 cursor-pointer outline-none focus:border-accent appearance-none bg-[url('data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2020%2020%22%20fill%3D%22none%22%3E%3Cpath%20d%3D%22M7%209l3%203%203-3%22%20stroke%3D%22%238b949e%22%20stroke-width%3D%221.5%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%2F%3E%3C%2Fsvg%3E')] bg-[right_10px_center] bg-no-repeat pr-8 min-w-[140px]"
                              >
                                <option value="All">All Categories ({catPool.length})</option>
                                {categories.map((c) => (
                                  <option key={c} value={c}>{c} ({counts[c]})</option>
                                ))}
                              </select>
                              <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2.5 py-1.5 rounded-md border ${paidVendorCategoryFilter !== 'All'
                                  ? 'bg-accent-soft border-accent/30 text-accent'
                                  : 'bg-slate-50 border-border text-text-secondary'
                                }`}>
                                {selectedCount} {selectedCount === 1 ? 'vendor' : 'vendors'}
                              </span>
                              {paidVendorCategoryFilter !== 'All' && (
                                <button
                                  onClick={() => setPaidVendorCategoryFilter('All')}
                                  className="inline-flex items-center gap-1 text-[10px] font-bold text-text-secondary hover:text-text-primary bg-white border border-border hover:border-border-light px-2.5 py-1.5 rounded-md transition-colors cursor-pointer"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  Clear
                                </button>
                              )}
                            </div>
                          );
                        })()}
                      </div>

                      {loadingPaidVendors ? (
                        <div className="p-12 text-center">
                          <div className="animate-spin w-6 h-6 border-2 border-accent border-t-transparent rounded-full mx-auto mb-3" />
                          <p className="text-xs text-text-secondary font-medium">Loading paid vendors...</p>
                        </div>
                      ) : (() => {
                        const tabVendors = paidVendors.filter(pv => {
                          if (pv.payment_status !== 'paid') return false;
                          if (paidVendorTab === 'registered' ? !pv.hasFormData : pv.hasFormData) return false;
                          if (paidVendorTab === 'registered') {
                            if (!hasGateDayTicket(pv, gateDayId)) return false;
                            const entered = isEnteredForGateDay(pv, gateDayId);
                            if (paidVendorEntryFilter === 'confirmed' && !entered) return false;
                            if (paidVendorEntryFilter === 'awaiting' && entered) return false;
                          }
                          if (paidVendorCategoryFilter !== 'All' &&
                              (pv.category || '').trim().toLowerCase() !== paidVendorCategoryFilter.trim().toLowerCase()) {
                            return false;
                          }
                          // NOTE: paidVendorSearch deliberately does NOT filter rows. It only
                          // drives the sticky quick mark-entry dropdown, so searching a walk-up
                          // vendor never disturbs the list/scroll position you're working through.
                          return true;
                        });

                        // Optional ordering by ticket number (rows without a ticket stay last).
                        if (paidVendorTicketSort !== 'none') {
                          const ticketNum = (t: any): number | null => {
                            const n = parseInt(String(t || '').replace(/\D/g, ''), 10);
                            return Number.isFinite(n) ? n : null;
                          };
                          tabVendors.sort((a, b) => {
                            const av = ticketNum(a.ticket_number);
                            const bv = ticketNum(b.ticket_number);
                            if (av === null && bv === null) return 0;
                            if (av === null) return 1;
                            if (bv === null) return -1;
                            return paidVendorTicketSort === 'asc' ? av - bv : bv - av;
                          });
                        }
                        return tabVendors.length === 0 ? (
                          <div className="p-12 text-center select-none">
                            {paidVendorCategoryFilter !== 'All' ? (
                              <>
                                <Tag className="w-10 h-10 text-text-tertiary mx-auto mb-3" />
                                <p className="text-sm text-text-primary font-semibold">No {paidVendorCategoryFilter} vendors in this view.</p>
                                <p className="text-xs text-text-secondary mt-1">Try another category or clear the filter to see all vendors.</p>
                              </>
                            ) : paidVendorTab === 'registered' ? (
                              paidVendorEntryFilter !== 'all' ? (
                                <>
                                  <DoorOpen className="w-10 h-10 text-text-tertiary mx-auto mb-3" />
                                  <p className="text-sm text-text-primary font-semibold">
                                    {paidVendorEntryFilter === 'confirmed' ? 'No vendors checked in yet.' : 'All vendors have checked in.'}
                                  </p>
                                  <p className="text-xs text-text-secondary mt-1">
                                    {paidVendorEntryFilter === 'confirmed'
                                      ? 'Mark vendors as they arrive at the gate; they will appear here.'
                                      : 'Switch to Confirmed to see who has entered the venue.'}
                                  </p>
                                </>
                              ) : (
                                <>
                                  <CreditCard className="w-10 h-10 text-text-tertiary mx-auto mb-3" />
                                  <p className="text-sm text-text-primary font-semibold">
                                    {gateDayId !== 'all'
                                      ? `No registered vendors for ${(() => { const d = editionDays.find((x) => x.id === gateDayId); return d ? dayLabel(d) : 'this day'; })()}.`
                                      : 'No registered vendors yet.'}
                                  </p>
                                  <p className="text-xs text-text-secondary mt-1">
                                    {gateDayId !== 'all'
                                      ? 'Switch to another day above, or check that vendors have tickets for this day.'
                                      : 'Vendors who complete the registration form will appear here.'}
                                  </p>
                                </>
                              )
                            ) : (
                              <>
                                <CreditCard className="w-10 h-10 text-text-tertiary mx-auto mb-3" />
                                <p className="text-sm text-text-primary font-semibold">All paid vendors have registered.</p>
                                <p className="text-xs text-text-secondary mt-1">CSV-imported vendors who haven&apos;t filled the form yet will appear here.</p>
                              </>
                            )}
                          </div>
                        ) : (
                          <div className="w-full overflow-x-auto">
                            <table className="w-full min-w-[1000px] border-collapse text-left text-xs">
                              <thead>
                                <tr className="bg-slate-50/80 border-b border-border">
                                  <th className="p-4 text-[10px] font-semibold text-text-secondary uppercase tracking-widest text-center">Ticket #</th>
                                  <th className="p-4 text-[10px] font-semibold text-text-secondary uppercase tracking-widest">Business Name</th>
                                  <th className="p-4 text-[10px] font-semibold text-text-secondary uppercase tracking-widest">Contact Name</th>
                                  <th className="p-4 text-[10px] font-semibold text-text-secondary uppercase tracking-widest">Phone</th>
                                  <th className="p-4 text-[10px] font-semibold text-text-secondary uppercase tracking-widest">Category</th>
                                  <th className="p-4 text-[10px] font-semibold text-text-secondary uppercase tracking-widest text-center">Tables</th>
                                  <th className="p-4 text-[10px] font-semibold text-text-secondary uppercase tracking-widest text-center">Status</th>
                                  {paidVendorTab === 'registered' && (
                                    <th className="p-4 text-[10px] font-semibold text-text-secondary uppercase tracking-widest text-center">
                                      Entry{gateDayId !== 'all' && editionDays.length > 1
                                        ? ` · ${(() => { const d = editionDays.find((x) => x.id === gateDayId); return d ? dayLabel(d) : ''; })()}`
                                        : ''}
                                    </th>
                                  )}
                                  <th className="p-4 text-[10px] font-semibold text-text-secondary uppercase tracking-widest text-right">Amount Paid</th>
                                  {paidVendorTab === 'registered' ? (
                                    <th className="p-4 text-[10px] font-semibold text-text-secondary uppercase tracking-widest">Registered</th>
                                  ) : (
                                    <th className="p-4 text-[10px] font-semibold text-text-secondary uppercase tracking-widest text-center">Action</th>
                                  )}
                                  <th className="p-4 text-[10px] font-semibold text-text-secondary uppercase tracking-widest text-center w-[60px]">Del</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-border text-xs">
                                {tabVendors.map((pv) => {
                                  // Row is scoped to the selected gate day when the
                                  // edition is multi-day, so one row = one entry button.
                                  const gateTicket = gateTicketFor(pv, gateDayId);
                                  const gateDay = gateTicket
                                    ? gateTicket.edition_days || editionDays.find((d) => d.id === gateTicket.edition_day_id)
                                    : null;
                                  const visibleTickets = gateDayId === 'all' ? (pv.tickets || []) : gateTicket ? [gateTicket] : [];
                                  const rowEntered = isEnteredForGateDay(pv, gateDayId);
                                  return (
                                  <tr
                                    key={pv.id}
                                    id={`paid-vendor-row-${pv.id}`}
                                    onClick={() => {
                                      setSelectedVendorForChoice(pv);
                                      setIsChoiceModalOpen(true);
                                    }}
                                    className={`hover:bg-slate-50/70 transition-colors cursor-pointer ${
                                      rowEntered ? 'bg-emerald-50/50' : ''
                                    } ${
                                      highlightedVendorId === pv.id
                                        ? 'ring-2 ring-accent ring-inset bg-accent-soft/70'
                                        : ''
                                    }`}
                                  >
                                    <td className="p-4 text-center">
                                      {visibleTickets.length > 1 ? (
                                        <div className="inline-flex flex-col gap-1">
                                          {visibleTickets.map((ticket: any) => {
                                            const day = ticket.edition_days || editionDays.find((d) => d.id === ticket.edition_day_id);
                                            return (
                                              <span
                                                key={ticket.id}
                                                title={day ? dayDateLabel(day) : undefined}
                                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded font-mono text-[10px] font-bold bg-accent-soft text-accent border border-accent/20 whitespace-nowrap"
                                              >
                                                <span className="text-[8px] uppercase font-sans">{day ? dayLabel(day) : 'Day'}</span>
                                                {normalizeTicketCode(ticket.ticket_code)}
                                              </span>
                                            );
                                          })}
                                        </div>
                                      ) : visibleTickets.length === 1 ? (
                                        <span
                                          className="inline-block px-2 py-0.5 rounded font-mono text-[11px] font-bold bg-accent-soft text-accent border border-accent/20"
                                          title={gateDay ? dayDateLabel(gateDay) : undefined}
                                        >
                                          {gateDay && (
                                            <span className="text-[8px] uppercase font-sans mr-1">{dayLabel(gateDay)}</span>
                                          )}
                                          {gateDay
                                            ? normalizeTicketCode(visibleTickets[0]?.ticket_code) || pv.ticket_number || '—'
                                            : pv.ticket_number || normalizeTicketCode(visibleTickets[0]?.ticket_code) || '—'}
                                        </span>
                                      ) : pv.ticket_number ? (
                                        <span className="inline-block px-2 py-0.5 rounded font-mono text-[11px] font-bold bg-accent-soft text-accent border border-accent/20">
                                          {pv.ticket_number}
                                        </span>
                                      ) : (
                                        <span className="text-text-tertiary font-mono text-[11px]">—</span>
                                      )}
                                    </td>
                                    <td className="p-4 font-semibold text-text-primary">{pv.business_name || '—'}</td>
                                    <td className="p-4 text-text-secondary font-medium">{pv.contact_name || '—'}</td>
                                    <td className="p-4 text-text-tertiary font-mono text-[11px]">
                                      {pv.phone ? (
                                        <span className="inline-flex items-center gap-1">
                                          <span>{pv.phone}</span>
                                          {role === 'super_admin' && <CopyPhoneButton phone={pv.phone} />}
                                        </span>
                                      ) : (
                                        <span className="text-text-tertiary italic">No phone</span>
                                      )}
                                    </td>
                                    <td className="p-4 text-text-secondary font-medium">{pv.category || '—'}</td>
                                    <td className="p-4 text-center" onClick={(e) => { if (canEditTables || editingTablesId === pv.id) e.stopPropagation(); }}>
                                      {editingTablesId === pv.id ? (
                                        <div className="inline-flex flex-col items-center gap-1">
                                          {(() => {
                                            const editDay = editingTablesDayId
                                              ? editionDays.find((d) => d.id === editingTablesDayId)
                                              : null;
                                            return editDay ? (
                                              <span className="text-[9px] font-bold text-accent uppercase tracking-wide whitespace-nowrap">
                                                {dayLabel(editDay)} tables
                                              </span>
                                            ) : null;
                                          })()}
                                          <div className="inline-flex items-center gap-1">
                                            <input
                                              autoFocus
                                              type="number"
                                              min={1}
                                              max={5}
                                              value={tablesDraft}
                                              onChange={(e) => { setTablesDraft(e.target.value); setTablesEditError(null); }}
                                              onKeyDown={(e) => {
                                                if (e.key === 'Enter') saveVendorTables(pv, editingTablesDayId ?? undefined);
                                                if (e.key === 'Escape') cancelEditingTables();
                                              }}
                                              disabled={savingTablesId === pv.id}
                                              className="w-14 bg-white border border-accent rounded-md px-2 py-1 text-text-primary text-xs font-mono text-center outline-none focus:ring-1 focus:ring-accent"
                                            />
                                            <button
                                              onClick={() => saveVendorTables(pv, editingTablesDayId ?? undefined)}
                                              disabled={savingTablesId === pv.id}
                                              title="Save tables"
                                              className="inline-flex items-center justify-center w-6 h-6 rounded-md text-white bg-accent hover:bg-accent-hover disabled:opacity-50 transition-colors cursor-pointer"
                                            >
                                              {savingTablesId === pv.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                                            </button>
                                            <button
                                              onClick={cancelEditingTables}
                                              disabled={savingTablesId === pv.id}
                                              title="Cancel"
                                              className="inline-flex items-center justify-center w-6 h-6 rounded-md text-text-secondary bg-white border border-border hover:text-text-primary hover:border-border-light disabled:opacity-50 transition-colors cursor-pointer"
                                            >
                                              <X className="w-3 h-3" />
                                            </button>
                                          </div>
                                          {tablesEditError && (
                                            <span className="text-[9px] text-red-600 font-semibold whitespace-nowrap">{tablesEditError}</span>
                                          )}
                                        </div>
                                      ) : (
                                        (() => {
                                          // Multi-day editions own a table count per
                                          // day. Show one badge per paid day so the
                                          // operator edits the right day's tables.
                                          const dayTickets = (pv.tickets || [])
                                            .filter((t: any) => t.edition_day_id)
                                            .sort(
                                              (a: any, b: any) =>
                                                (a.edition_days?.day_number || 0) - (b.edition_days?.day_number || 0)
                                            );

                                          if (editionDays.length > 1 && dayTickets.length > 0) {
                                            return (
                                              <div className="inline-flex flex-col items-center gap-1">
                                                {dayTickets.map((ticket: any) => {
                                                  const day = ticket.edition_days || editionDays.find((d) => d.id === ticket.edition_day_id);
                                                  const count = normalizeTables(ticket.tables);
                                                  const content = (
                                                    <>
                                                      <span className="text-[8px] uppercase font-sans">{day ? dayLabel(day) : 'Day'}</span>
                                                      <LayoutGrid className="w-3 h-3" />
                                                      {count}
                                                    </>
                                                  );
                                                  return canEditTables ? (
                                                    <button
                                                      key={ticket.id || ticket.edition_day_id}
                                                      type="button"
                                                      onClick={() => startEditingTables(pv, ticket.edition_day_id)}
                                                      title={`Click to change ${day ? dayLabel(day) : 'this day'}'s tables`}
                                                      className="group inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-accent-soft text-accent border border-accent/20 whitespace-nowrap hover:bg-accent/15 transition-colors cursor-pointer"
                                                    >
                                                      {content}
                                                      <Edit3 className="w-2.5 h-2.5 opacity-0 group-hover:opacity-100 transition-opacity" />
                                                    </button>
                                                  ) : (
                                                    <span
                                                      key={ticket.id || ticket.edition_day_id}
                                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-accent-soft text-accent border border-accent/20 whitespace-nowrap"
                                                    >
                                                      {content}
                                                    </span>
                                                  );
                                                })}
                                              </div>
                                            );
                                          }

                                          const tablesDisplay = Number(pv.tables) > 1 ? (
                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-accent-soft text-accent border border-accent/20 whitespace-nowrap">
                                              <LayoutGrid className="w-3 h-3" />
                                              {Number(pv.tables)} tables
                                            </span>
                                          ) : (
                                            <span className="text-text-secondary font-medium font-mono text-xs">{normalizeTables(pv.tables)}</span>
                                          );
                                          // Admins get a clickable editor; everyone else gets a plain
                                          // span so the click still bubbles to the row and opens details.
                                          return canEditTables ? (
                                            <button
                                              type="button"
                                              onClick={() => startEditingTables(pv)}
                                              title="Click to change the number of tables"
                                              className="group inline-flex items-center gap-1.5 px-2 py-1 rounded-md transition-colors hover:bg-slate-100 cursor-pointer"
                                            >
                                              {tablesDisplay}
                                              <Edit3 className="w-3 h-3 text-text-tertiary opacity-0 group-hover:opacity-100 transition-opacity" />
                                            </button>
                                          ) : (
                                            <span className="inline-flex items-center gap-1.5 px-2 py-1">{tablesDisplay}</span>
                                          );
                                        })()
                                      )}
                                    </td>
                                    <td className="p-4 text-center">
                                      <span className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${pv.payment_status === 'paid' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' :
                                          pv.payment_status === 'waived' ? 'bg-slate-100 text-slate-700 border border-slate-200' :
                                            'bg-amber-50 text-amber-700 border border-amber-200'
                                        }`}>
                                        {pv.payment_status}
                                      </span>
                                    </td>
                                    {paidVendorTab === 'registered' && (
                                      <td className="p-4 text-center" onClick={(e) => e.stopPropagation()}>
                                        {gateTicket ? (
                                          <button
                                            onClick={() => handleToggleTicketEntry(pv.id, gateTicket)}
                                            disabled={!canManagePaidVendors}
                                            aria-busy={savingTicketIds.has(gateTicket.id)}
                                            title={
                                              rowEntered
                                                ? `${gateDay ? dayLabel(gateDay) : 'Ticket'} checked in. Click to undo.`
                                                : `Mark entry for ${gateDay ? dayLabel(gateDay) : 'this day'}`
                                            }
                                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold border whitespace-nowrap transition-colors cursor-pointer ${
                                              rowEntered
                                                ? 'bg-emerald-100 text-emerald-800 border-emerald-300 hover:bg-emerald-200'
                                                : 'bg-white text-text-secondary border-border hover:border-emerald-300 hover:text-emerald-700 hover:bg-emerald-50'
                                            }`}
                                          >
                                            {savingTicketIds.has(gateTicket.id) ? (
                                              <Loader2 className="w-3 h-3 animate-spin" />
                                            ) : rowEntered ? (
                                              <ShieldCheck className="w-3 h-3" />
                                            ) : (
                                              <DoorOpen className="w-3 h-3" />
                                            )}
                                            {gateDay ? dayLabel(gateDay) : 'Day'} · {rowEntered ? 'In' : 'Mark Entry'}
                                          </button>
                                        ) : visibleTickets.length > 0 && editionDays.length > 1 ? (
                                          <div className="inline-flex flex-col items-center gap-1">
                                            {visibleTickets.map((ticket: any) => {
                                              const day = ticket.edition_days || editionDays.find((d) => d.id === ticket.edition_day_id);
                                              const checkedIn = !!ticket.check_in_time;
                                              return (
                                                <button
                                                  key={ticket.id}
                                                  onClick={() => handleToggleTicketEntry(pv.id, ticket)}
                                                  disabled={!canManagePaidVendors}
                                                  aria-busy={savingTicketIds.has(ticket.id)}
                                                  title={
                                                    checkedIn
                                                      ? `${day ? dayLabel(day) : 'Ticket'} checked in. Click to undo.`
                                                      : `Mark entry for ${day ? dayLabel(day) : 'this day'}`
                                                  }
                                                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[9px] font-bold border whitespace-nowrap transition-colors cursor-pointer ${
                                                    checkedIn
                                                      ? 'bg-emerald-100 text-emerald-800 border-emerald-300 hover:bg-emerald-200'
                                                      : 'bg-white text-text-secondary border-border hover:border-emerald-300 hover:text-emerald-700 hover:bg-emerald-50'
                                                  }`}
                                                >
                                                  {savingTicketIds.has(ticket.id) ? (
                                                    <Loader2 className="w-3 h-3 animate-spin" />
                                                  ) : checkedIn ? (
                                                    <ShieldCheck className="w-3 h-3" />
                                                  ) : (
                                                    <DoorOpen className="w-3 h-3" />
                                                  )}
                                                  {day ? dayLabel(day) : 'Day'} · {checkedIn ? 'In' : 'Entry'}
                                                </button>
                                              );
                                            })}
                                          </div>
                                        ) : rowEntered ? (
                                          <button
                                            onClick={() => handleToggleVendorEntry(pv)}
                                            disabled={!canManagePaidVendors}
                                            title={`Checked in ${new Date(pv.check_in_time!).toLocaleString()} — click to undo`}
                                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 hover:bg-emerald-200 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
                                          >
                                            <ShieldCheck className="w-3 h-3" />
                                            Confirmed
                                          </button>
                                        ) : (
                                          <button
                                            onClick={() => handleToggleVendorEntry(pv)}
                                            disabled={!canManagePaidVendors}
                                            title="Confirm this vendor has entered the venue"
                                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold text-text-secondary bg-white border border-border hover:border-emerald-300 hover:text-emerald-700 hover:bg-emerald-50 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
                                          >
                                            <DoorOpen className="w-3 h-3" />
                                            Mark Entry
                                          </button>
                                        )}
                                      </td>
                                    )}
                                    <td className="p-4 text-right" onClick={(e) => e.stopPropagation()}>
                                      <button
                                        onClick={() => {
                                          setSelectedVendorForFeeEdit(pv);
                                          setIsVendorFeeModalOpen(true);
                                        }}
                                        className="group inline-flex items-center gap-1.5 hover:bg-slate-100 px-2 py-1 rounded-md transition-colors cursor-pointer"
                                        title="Click to edit fee or manage standard/override rate"
                                      >
                                        <span className="text-text-primary font-bold font-mono text-xs">
                                          UGX {Number(pv.amount_paid || 0).toLocaleString()}
                                        </span>
                                        {pv.fee_source === 'override' && (
                                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-50 text-amber-700 border border-amber-200" title="Custom override rate (protected from standard fee sync)">
                                            ⚡ Override
                                          </span>
                                        )}
                                        <Edit3 className="w-3 h-3 text-text-tertiary opacity-0 group-hover:opacity-100 transition-opacity" />
                                      </button>
                                    </td>
                                    {paidVendorTab === 'registered' ? (
                                      <td className="p-4 text-text-secondary font-medium">
                                        {pv.created_at ? new Date(pv.created_at).toLocaleDateString() : '—'}
                                      </td>
                                    ) : (
                                      <td className="p-4 text-center" onClick={e => e.stopPropagation()}>
                                        <button
                                          onClick={() => {
                                            setSelectedVendorForChoice(pv);
                                            setIsChoiceModalOpen(true);
                                          }}
                                          className="text-[10px] font-bold text-amber-700 hover:text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 px-2.5 py-1 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                                        >
                                          Fill In Details →
                                        </button>
                                      </td>
                                    )}
                                    <td className="p-4 text-center" onClick={e => e.stopPropagation()}>
                                      <button
                                        onClick={() => handleVoidPaidVendor(pv)}
                                        title="Skip vendor (removes from lists; keeps ticket numbers and audit history)"
                                        className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-text-tertiary hover:text-amber-600 hover:bg-amber-50 border border-transparent hover:border-amber-200 transition-colors cursor-pointer"
                                      >
                                        <Ban className="w-4 h-4" />
                                      </button>
                                    </td>
                                  </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        );
                      })()}
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        )}

        {/* FINANCE MODULE */}
        {visibleNav === 'finance' && (
          <FinanceDashboard canManage={canManageFinance} />
        )}

        {/* 4. QUICK ENTRY PANEL
            Layout (width/centering) is owned by the shared <PageContainer>.
            Do NOT add per-edition/route width or spacing overrides here. */}
        {visibleNav === 'quick-entry' && (
          <PageContainer
            data-testid="quick-entry-page"
            className="space-y-5 animate-fade-in text-left"
          >
            <div className="flex items-center gap-2">
              <div className="w-1.5 h-5 bg-accent rounded-full" />
              <div>
                <h1 className="text-xl font-bold tracking-tight text-text-primary">Quick Entry Panel</h1>
                <p className="text-xs text-text-secondary mt-0.5">Admin-side data entry forms for fast registration workflows.</p>
              </div>
            </div>

            {/* Active Workspace summary */}
            <div className="bg-white border border-border rounded-xl p-4 flex items-center justify-between select-none shadow-xs">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-accent-soft text-accent flex items-center justify-center font-bold">
                  <Map className="w-4 h-4" />
                </div>
                <div>
                  <label className="text-[9px] font-semibold text-text-tertiary uppercase tracking-widest block">Active Workspace</label>
                  <span className="text-xs font-bold text-text-primary flex items-center gap-1.5 mt-0.5">
                    {activeRegion ? activeRegion.name : 'No Region'}
                    <span className="text-border-light font-normal">/</span>
                    <span className="text-accent">{activeEdition ? activeEdition.name : 'No Edition'}</span>
                  </span>
                </div>
              </div>
              <Badge variant={activeEdition ? "success" : "neutral"} size="sm" className="font-extrabold select-none uppercase">
                {activeEdition ? "Ready" : "Select Edition"}
              </Badge>
            </div>

            <QuickEntryPanel
              disabled={!activeEdition || !canManageQuickEntry}
              activeTab={quickEntryTab}
              onTabChange={setQuickEntryTab}
              isOpen={isQuickEntryOpen}
              onToggleCollapse={() => setIsQuickEntryOpen(!isQuickEntryOpen)}
              activeEdition={activeEdition}
              onPaidSubmit={handleDynamicPaidSubmit}
              onCollectionSubmit={handleDynamicCollectionSubmit}
              onWalkinSubmit={handleDynamicWalkinSubmit}
              onPhoneLookup={handleDynamicPhoneLookup}
              onGenerateLink={handleGenerateQuickEntryLink}
              editionDays={editionDays}
              selectedLinkDayIds={selectedLinkDayIds}
              onToggleLinkDay={(dayId) =>
                setSelectedLinkDayIds((prev) =>
                  prev.includes(dayId) ? prev.filter((id) => id !== dayId) : [...prev, dayId]
                )
              }
              linkBatchCount={linkBatchCount}
              onLinkBatchCountChange={setLinkBatchCount}
              paidCount={runningCount}
              collectionCount={dataCollectedListCount}
              walkinCount={runningWalkins}
              paidSuccessState={{
                show: paidSuccessState.show,
                name: paidSuccessState.vendorName,
                ticketData: paidSuccessState.ticketData,
                onAddAnother: () => resetPaidForm()
              }}
              collectionSuccessState={{
                show: collectionSuccessState.show,
                name: collectionSuccessState.vendorName,
                onAddAnother: () => resetCollectionForm()
              }}
              walkinSuccessState={{
                show: walkinSuccessState.show,
                name: walkinSuccessState.visitorName,
                onAddAnother: () => resetWalkinForm()
              }}
            />

            {/* Live Session Activity Feed */}
            <div className="bg-white border border-border rounded-xl overflow-hidden mt-6 animate-fade-in select-none shadow-xs">
              <div className="p-4 bg-slate-50/50 border-b border-border flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="relative flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-accent opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-accent"></span>
                  </span>
                  <h3 className="text-xs font-semibold text-text-primary uppercase tracking-widest">Live Session Entries</h3>
                </div>
                {recentActivities.length > 0 && (
                  <button
                    onClick={() => setRecentActivities([])}
                    className="text-[10px] font-semibold text-red-600 hover:underline cursor-pointer transition-all"
                  >
                    Clear Log
                  </button>
                )}
              </div>

              <div className="p-4 max-h-[380px] overflow-y-auto space-y-2.5">
                {recentActivities.length === 0 ? (
                  <div className="text-center py-8 border border-dashed border-border rounded-lg bg-slate-50/50">
                    <p className="text-xs text-text-secondary">No entries recorded this session yet.</p>
                    <p className="text-[10px] text-text-tertiary mt-1">Newly submitted registrations will appear here in real-time.</p>
                  </div>
                ) : (
                  recentActivities.map((activity) => {
                    const getIcon = () => {
                      switch (activity.type) {
                        case 'paid': return <Users className="w-4 h-4 text-emerald-600" />;
                        case 'collection': return <Database className="w-4 h-4 text-accent" />;
                        case 'walkin': return <Footprints className="w-4 h-4 text-purple-600" />;
                      }
                    };
                    const getBadgeColor = () => {
                      switch (activity.type) {
                        case 'paid': return 'bg-emerald-50 text-emerald-700 border-emerald-200';
                        case 'collection': return 'bg-accent-soft text-accent border-accent/20';
                        case 'walkin': return 'bg-purple-50 text-purple-700 border-purple-200';
                      }
                    };
                    const getLabel = () => {
                      switch (activity.type) {
                        case 'paid': return 'Paid Vendor';
                        case 'collection': return 'Collection';
                        case 'walkin': return 'Walk-in';
                      }
                    };

                    return (
                      <div
                        key={activity.id}
                        className="flex items-center justify-between p-3.5 rounded-lg border border-border bg-white hover:bg-slate-50/80 transition-all"
                      >
                        <div className="flex items-center gap-3">
                          <div className="p-2 rounded-lg bg-slate-50 border border-border flex items-center justify-center">
                            {getIcon()}
                          </div>
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-text-primary text-xs">{activity.name}</span>
                              <span className={`text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${getBadgeColor()}`}>
                                {getLabel()}
                              </span>
                            </div>
                            <div className="text-[10px] text-text-secondary flex items-center gap-1.5">
                              <span>{activity.detail}</span>
                              {activity.phone && (
                                <>
                                  <span className="text-text-tertiary">•</span>
                                  <span className="font-mono">{activity.phone}</span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] font-mono font-medium text-text-tertiary">{activity.timestamp}</span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </PageContainer>
        )}

        {/* IMPORT/EXPORT PANEL */}
        {visibleNav === 'import-export' && (
          <div className="space-y-6 animate-fade-in text-left">
            <div className="flex justify-between items-center flex-wrap gap-4">
              <div className="flex items-center gap-2">
                <div className="w-1.5 h-5 bg-accent rounded-full" />
                <div>
                  <h1 className="text-xl font-bold tracking-tight text-text-primary">Data Import & Export Pipeline</h1>
                  <p className="text-xs text-text-secondary mt-0.5">Upload external CSV records or extract compiled event data sheets.</p>
                </div>
              </div>
            </div>

            {/* Active Workspace summary */}
            <div className="bg-white border border-border rounded-xl p-4 flex items-center justify-between select-none max-w-xl shadow-xs">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-accent-soft text-accent flex items-center justify-center font-bold">
                  <Map className="w-4 h-4" />
                </div>
                <div>
                  <label className="text-[9px] font-semibold text-text-tertiary uppercase tracking-widest block">Active Workspace</label>
                  <span className="text-xs font-bold text-text-primary flex items-center gap-1.5 mt-0.5">
                    {activeRegion ? activeRegion.name : 'No Region'}
                    <span className="text-border-light font-normal">/</span>
                    <span className="text-accent">{activeEdition ? activeEdition.name : 'No Edition'}</span>
                  </span>
                </div>
              </div>
              <Badge variant={activeEdition ? "success" : "neutral"} size="sm" className="font-extrabold select-none uppercase">
                {activeEdition ? "Ready" : "Select Edition"}
              </Badge>
            </div>

            {/* Hidden file inputs */}
            <input
              type="file"
              ref={fileInputRef1}
              className="hidden"
              accept=".csv"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) handleImportCollectedData(f); }}
            />
            <input
              type="file"
              ref={fileInputRef2}
              className="hidden"
              accept=".csv"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) handleImportWalkins(f); }}
            />

            {/* Upload Cards Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 select-none">
              {/* Card 1: Kobo data */}
              <div className="bg-white border border-border rounded-xl p-6 flex flex-col justify-between relative overflow-hidden shadow-xs">
                {!activeEdition && (
                  <div className="absolute inset-0 bg-white/85 backdrop-blur-xs flex items-center justify-center p-4 text-center z-10">
                    <span className="text-xs text-text-secondary font-semibold">Select active edition to upload</span>
                  </div>
                )}
                <div className="space-y-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-lg bg-accent-soft text-accent flex items-center justify-center">
                      <Database className="w-5 h-5 animate-pulse" />
                    </div>
                    <h3 className="font-bold text-sm text-text-primary">Upload Collected Data (Kobo / CSV)</h3>
                  </div>
                  <p className="text-xs text-text-secondary leading-relaxed">
                    Historical demographics survey or direct Kobo export sheets from past market activities.
                  </p>
                  <p className="text-[10px] text-text-tertiary italic leading-relaxed">
                    Note: CSV must be exported from the standard Quonnect KoboCollect form. Older form exports may have missing fields.
                  </p>
                  <div className="inline-block bg-slate-100 border border-border rounded-md px-3 py-1.5 text-[10px] text-text-secondary font-mono">
                    name · phone · business_name · category · employees
                  </div>
                </div>
                <div className="pt-5">
                  <Button variant="primary" fullWidth onClick={() => fileInputRef1.current?.click()} disabled={isImporting}>
                    <span>{isImporting ? "Importing..." : "Upload CSV"}</span>
                  </Button>
                </div>
              </div>

              {/* Card 2: Walk-in records */}
              <div className="bg-white border border-border rounded-xl p-6 flex flex-col justify-between relative overflow-hidden shadow-xs">
                {!activeEdition && (
                  <div className="absolute inset-0 bg-white/85 backdrop-blur-xs flex items-center justify-center p-4 text-center z-10">
                    <span className="text-xs text-text-secondary font-semibold">Select active edition to upload</span>
                  </div>
                )}
                <div className="space-y-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center border border-amber-200">
                      <Footprints className="w-5 h-5 animate-pulse" />
                    </div>
                    <h3 className="font-bold text-sm text-text-primary">Upload Walk-in Records</h3>
                  </div>
                  <p className="text-xs text-text-secondary leading-relaxed">
                    Visitor log sheets compiled manually or through gate-keeping forms outside the network range.
                  </p>
                  <div className="inline-block bg-slate-100 border border-border rounded-md px-3 py-1.5 text-[10px] text-text-secondary font-mono">
                    Full Name · Phone Number · Email · Business Type · Age
                  </div>
                </div>
                <div className="pt-5">
                  <Button variant="primary" fullWidth onClick={() => fileInputRef2.current?.click()}>
                    <span>Upload CSV</span>
                  </Button>
                </div>
              </div>
            </div>

            {/* Clear Edition Data Section */}
            <div className="bg-red-50/50 border border-red-200 rounded-xl p-6 select-none flex flex-col md:flex-row items-center justify-between gap-4 shadow-xs">
              <div className="space-y-1 text-left flex-1">
                <h3 className="font-bold text-sm text-red-700">Clear responses for active edition</h3>
                <p className="text-xs text-red-900/80 leading-normal max-w-xl">
                  Delete existing survey responses and imported vendor records associated with <span className="font-bold text-red-950">{activeEdition ? activeEdition.name : 'the selected edition'}</span>. This lets you re-import clean CSV files without duplicates.
                </p>
              </div>
              <div className="shrink-0">
                <Button variant="danger" onClick={handleClearEditionData} disabled={!activeEdition} className="bg-red-600 text-white hover:bg-red-700 border-none font-semibold">
                  <span>Clear & Reset Data</span>
                </Button>
              </div>
            </div>

            {/* Export Sheets Panel */}
            <div className="bg-white border border-border rounded-xl p-6 select-none space-y-4 shadow-xs">
              <div>
                <h3 className="font-bold text-sm text-text-primary">Export Active Region Data Sheets</h3>
                <p className="text-xs text-text-secondary mt-0.5">
                  Download complete data spreadsheets filtered for active region: <span className="font-bold text-accent">{activeRegion ? activeRegion.name : 'No active region'}</span>.
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
                <Button variant="secondary" onClick={handleExportVendors} disabled={!activeRegion}>
                  <span>Export Vendors CSV</span>
                </Button>
                <Button variant="secondary" onClick={handleExportWalkins} disabled={!activeRegion}>
                  <span>Export Walk-ins CSV</span>
                </Button>
                <Button variant="secondary" onClick={handleExportResponses} disabled={!activeRegion}>
                  <span>Export Survey Responses CSV</span>
                </Button>
              </div>
            </div>

            {/* Recent Uploads Table */}
            <div className="bg-white border border-border rounded-xl p-6 select-none shadow-xs">
              <div className="font-bold text-xs text-text-primary mb-3">Recent Uploads Log</div>
              <div className="text-xs text-text-secondary py-2">
                No recent spreadsheet uploads logged for the selected edition/region.
              </div>
            </div>

            {/* Data Audit Panel */}
            <div className="pt-2">
              <DataAuditPanel onRefresh={() => { fetchVendors(); fetchSurveyResponses(); }} />
            </div>
          </div>
        )}

        {/* CREATE MARKET PANEL */}
        {visibleNav === 'markets' && (
          <MarketConfigurationPanel />
        )}

        {/* 6. FORM TEMPLATE LIST / FORM BUILDER MANAGEMENT SCREEN */}
        {visibleNav === 'formbuilder' && (
          <FormBuilderPanel />
        )}

        {/* JOBS SUPPORTED */}
        {visibleNav === 'jobs' && (
          <JobsSupportedPanel
            activeRegion={activeRegion}
            activeEdition={activeEdition}
            editions={ctxEditions}
          />
        )}

        {/* SETTINGS */}
        {visibleNav === 'settings' && (
          <SettingsView
            currentUserRole={role}
            currentUserId={profile?.user_id || ''}
          />
        )}

        {/* STICKER PRINTING (super admin only) */}
        {visibleNav === 'stickers' && (
          <StickersView canPrint={role === 'admin' || role === 'super_admin'} />
        )}

        {visibleNav === '__no_access__' && (
          <div className="py-24 text-center border border-dashed border-border rounded-lg select-none text-left animate-fade-in">
            <ShieldCheck className="w-12 h-12 text-amber-500 mx-auto mb-3 opacity-80" />
            <h3 className="text-sm font-bold text-text-primary">No sections assigned yet</h3>
            <p className="text-xs text-text-secondary max-w-sm mx-auto mt-2">
              Your account is set up as a Regional Manager, but an administrator has not
              granted access to any sections for your region yet.
            </p>
          </div>
        )}

        {/* 7. OTHER SYSTEM PLACES (PLACEHOLDERS) */}
        {!['overview', 'vendors', 'ratings', 'walkins', 'quick-entry', 'formbuilder', 'import-export', 'markets', 'jobs', 'paid-vendors', 'finance', 'settings', 'stickers', '__no_access__'].includes(visibleNav) && (
          <div className="py-24 text-center border border-dashed border-border rounded-lg select-none text-left animate-fade-in">
            <ClipboardList className="w-12 h-12 text-green mx-auto mb-3 opacity-80" />
            <h3 className="text-sm font-bold text-text-primary">Module Under Implementation</h3>
            <p className="text-xs text-text-secondary max-w-sm mx-auto mt-2">
              The <span className="text-green font-semibold">"{activeNav}"</span> screen has scaffolding definitions ready and is scheduled for implementation in the next milestone phase.
            </p>
            <div className="mt-5 flex justify-center gap-2.5">
              <Button variant="secondary" onClick={() => setActiveNav('overview')}>
                Return to Dashboard
              </Button>
            </div>
          </div>
        )}
      </>

      {/* ==========================================
          MODALS & DRAWERS OVERLAYS
          ========================================== */}

      {/* Vendor Detail Drawer Panel */}
      <VendorDetailPanel
        isOpen={isDetailOpen}
        onClose={() => {
          setIsDetailOpen(false);
          setSelectedVendorId(null);
        }}
        vendor={activeVendorDetail}
        onRateVendor={(id) => {
          const v = vendors.find(x => x.id === id);
          if (v) {
            setVendorToRate(v);
            setIsRatingModalOpen(true);
          }
        }}
        onExport={() => {
          setIsExportModalOpen(true);
        }}
        onCollectSurvey={role === 'super_admin' ? openSurveyForVendor : undefined}
        showSurveyData={role === 'super_admin'}
        canCopyPhone={role === 'super_admin'}
        historyLoading={vendorHistoryLoading}
        isAdmin={canManageVendors}
        onEdit={(id) => {
          const vendorObj = vendors.find(v => v.id === id);
          if (vendorObj) {
            setEditingVendorId(id);
            setEditingVendorName(vendorObj.name);
            setIsEditModalOpen(true);
            setIsDetailOpen(false);
          }
        }}
        onFlagMerge={(id) => {
          const vendorObj = vendors.find(v => v.id === id);
          if (vendorObj) {
            const newProposal = {
              id: 'mp_' + Math.random().toString(36).substring(7),
              sourceVendor: {
                id: vendorObj.id,
                name: vendorObj.name,
                phone: vendorObj.phone,
                businessName: vendorObj.businessName,
                gender: vendorObj.gender,
                status: vendorObj.status,
                region: vendorObj.region,
                attendanceCount: vendorObj.attendanceCount,
                lastSeen: vendorObj.lastSeen
              },
              targetVendorId: vendors.find(v => v.id !== id)?.id || id,
              reason: 'admin_manual',
              createdAt: new Date().toISOString().replace('T', ' ').substring(0, 16)
            };
            setMergeProposals([newProposal, ...mergeProposals]);
            alert('Vendor flagged. Proposal added to Data Audit review queue.');
            setIsDetailOpen(false);
          }
        }}
      />

      {/* Vendor Marketing Power Rating Modal */}
      <VendorRatingModal
        isOpen={isRatingModalOpen}
        onClose={() => {
          setIsRatingModalOpen(false);
          setVendorToRate(null);
        }}
        vendor={vendorToRate}
        activeEdition={activeEdition}
        onRatingSaved={(vendorId, newRating, newNote, newAvg) => {
          setVendors(prev => prev.map(v => {
            if (v.id === vendorId) {
              return {
                ...v,
                rating: newRating,
                ratingNote: newNote,
                avgRating: newAvg !== undefined && newAvg !== null ? newAvg : (newRating !== null ? newRating : v.avgRating),
              };
            }
            return v;
          }));
        }}
      />

      {/* Bulk Rating Modal */}
      <BulkRatingModal
        isOpen={isBulkRatingModalOpen}
        onClose={() => setIsBulkRatingModalOpen(false)}
        selectedVendorIds={selectedVendorIds}
        activeEdition={activeEdition}
        onBulkRatingComplete={(vendorIds, newRating, newNote) => {
          const idSet = new Set(vendorIds);
          setVendors(prev => prev.map(v => {
            if (idSet.has(v.id)) {
              return {
                ...v,
                rating: newRating,
                ratingNote: newNote,
              };
            }
            return v;
          }));
          setSelectedVendorIds([]);
        }}
      />

      {/* Customizable Vendor CSV Export Modal */}
      <VendorExportModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        editions={ctxEditions}
        regions={ctxRegions}
        activeEdition={activeEdition}
        activeRegion={activeRegion}
      />

      {/* Edit Vendor Modal */}
      <EditVendorModal
        isOpen={isEditModalOpen}
        onClose={() => {
          setIsEditModalOpen(false);
          setEditingVendorId(null);
          setEditingVendorName('');
        }}
        onBack={() => {
          setIsEditModalOpen(false);
          setEditingVendorId(null);
          setEditingVendorName('');
          // Re-open choice modal if we came from it
          if (selectedVendorForChoice) {
            setIsChoiceModalOpen(true);
          }
        }}
        vendorId={editingVendorId || ''}
        vendorName={editingVendorName}
        activeEdition={activeEdition}
        onSaved={() => {
          setIsEditModalOpen(false);
          setEditingVendorId(null);
          setEditingVendorName('');
          setSelectedVendorForChoice(null);
          fetchVendors();
          fetchSurveyResponses();
          fetchOverviewCounts();
          addToast(`Submission updated successfully for "${editingVendorName}"!`, 'success');
        }}
      />

      {/* Vendor Form Choice Modal — intercepts all 'Fill In Details' entry points */}
      <VendorFormChoiceModal
        isOpen={isChoiceModalOpen}
        onClose={() => {
          setIsChoiceModalOpen(false);
          setSelectedVendorForChoice(null);
        }}
        vendor={selectedVendorForChoice}
        activeEdition={activeEdition}
        onChoosePaidDetails={(vendor) => {
          setIsChoiceModalOpen(false);
          setSelectedVendorForDetails(vendor);
          setSelectedVendorForChoice(vendor); // keep reference for back-nav
          setIsPaidDetailsModalOpen(true);
        }}
        onChooseFieldData={(vendor) => {
          setIsChoiceModalOpen(false);
          setSelectedPaidVendor(vendor);
          setIsPaidVendorModalOpen(true);
        }}
      />

      {/* Paid Vendor Details Edit Modal */}
      <PaidVendorDetailsModal
        isOpen={isPaidDetailsModalOpen}
        onClose={() => {
          setIsPaidDetailsModalOpen(false);
          setSelectedVendorForDetails(null);
        }}
        onBack={() => {
          setIsPaidDetailsModalOpen(false);
          setSelectedVendorForDetails(null);
          if (selectedVendorForChoice) {
            setIsChoiceModalOpen(true);
          }
        }}
        vendor={selectedVendorForDetails}
        activeEdition={activeEdition}
        onSaved={() => {
          setIsPaidDetailsModalOpen(false);
          setSelectedVendorForDetails(null);
          setSelectedVendorForChoice(null);
          fetchVendors();
          fetchPaidVendors();
          addToast(`Vendor details updated successfully!`, 'success');
        }}
      />

      {/* Paid Vendor Field Data Collection Modal */}
      <PaidVendorCollectionModal
        isOpen={isPaidVendorModalOpen}
        onClose={() => {
          setIsPaidVendorModalOpen(false);
          setSelectedPaidVendor(null);
        }}
        onBack={() => {
          setIsPaidVendorModalOpen(false);
          // Re-open choice modal for the same vendor
          if (selectedPaidVendor) {
            setSelectedVendorForChoice(selectedPaidVendor);
            setIsChoiceModalOpen(true);
          }
          setSelectedPaidVendor(null);
        }}
        vendor={selectedPaidVendor}
        activeEdition={activeEdition}
        onSaved={(vendorName) => {
          setIsPaidVendorModalOpen(false);
          setSelectedPaidVendor(null);
          fetchVendors();
          fetchSurveyResponses();
          fetchOverviewCounts();
          addToast(`Field data collected for "${vendorName}"!`, 'success');
        }}
      />

      {/* Vendors Directory — Add / Update Survey Data */}
      <PaidVendorCollectionModal
        isOpen={isSurveyCollectionModalOpen}
        onClose={() => {
          setIsSurveyCollectionModalOpen(false);
          setSelectedSurveyVendor(null);
        }}
        vendor={selectedSurveyVendor}
        activeEdition={activeEdition}
        onSaved={(vendorName) => {
          setIsSurveyCollectionModalOpen(false);
          setSelectedSurveyVendor(null);
          fetchVendors();
          fetchSurveyResponses();
          fetchOverviewCounts();
          addToast(`Survey data saved for "${vendorName}"!`, 'success');
        }}
      />

      {/* Vendor Fee Override Modal */}
      <VendorFeeEditModal
        isOpen={isVendorFeeModalOpen}
        onClose={() => {
          setIsVendorFeeModalOpen(false);
          setSelectedVendorForFeeEdit(null);
        }}
        vendor={selectedVendorForFeeEdit}
        activeEdition={activeEdition}
        onFeeUpdated={() => {
          fetchPaidVendors();
          fetchOverviewCounts();
          addToast('Vendor payment amount updated successfully', 'success');
        }}
      />

      {/* Generated link Modal Overlay */}
      {isLinkModalOpen && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 z-[9000] select-none text-left">
          <div role="dialog" aria-modal="true" className="bg-white border border-border rounded-xl max-w-md w-full p-5 shadow-xl animate-scale-up space-y-4.5">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 bg-sky-50 text-accent rounded-full flex items-center justify-center">
                <LinkIcon className="w-5 h-5 text-accent" />
              </div>
              <div>
                <h3 className="text-xs font-bold text-text-primary uppercase tracking-wider">
                  {generatedLinkSlug === 'paid_vendor_registration' ? 'Single-Use Vendor Ticket Link' : 'Collection Link Created'}
                </h3>
                <span className="text-[10px] text-text-tertiary font-semibold uppercase mt-0.5">
                  {generatedLinkSlug === 'paid_vendor_registration' ? 'One-Time Registration & Ticket Issuance' : 'Secure Form Distribution'}
                </span>
              </div>
            </div>

            <div className="space-y-3">
              <p className="text-xs text-text-secondary leading-normal">
                {generatedLinkSlug === 'paid_vendor_registration'
                  ? 'Share this secure one-time link with a vendor. As soon as they complete registration, this link will automatically expire and assign them their official admission ticket number based on earlier registrations.'
                  : 'Share this secure URL with field data collectors. Session keys will automatically clear on tab close.'}
              </p>

              {/* URL Link Input copy box */}
              <div className="space-y-1">
                <span className="text-[10px] text-text-tertiary uppercase font-bold">Secure Form Address</span>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={generatedLinkUrl}
                    readOnly
                    className="flex-1 bg-white border border-border rounded-md px-3 py-1.5 text-xs text-accent font-mono outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className="p-2 bg-slate-100 border border-border rounded-md text-text-secondary hover:text-accent cursor-pointer"
                  >
                    {copiedText ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {generatedLinkUrls.length > 1 && (
                <div className="space-y-1">
                  <span className="text-[10px] text-text-tertiary uppercase font-bold">
                    {generatedLinkUrls.length} links generated (one per vendor)
                  </span>
                  <div className="max-h-40 overflow-y-auto rounded-md border border-border bg-slate-50 p-2 space-y-1">
                    {generatedLinkUrls.map((url, index) => (
                      <div key={url} className="flex items-center gap-2">
                        <span className="text-[9px] font-mono text-text-tertiary w-4">{index + 1}</span>
                        <code className="flex-1 truncate text-[9px] font-mono text-accent">{url}</code>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {generatedLinkSlug === 'paid_vendor_registration' && editionDays.length > 1 && (
                <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3 text-[11px] text-emerald-800">
                  <span className="font-bold">Paid days on this link:</span>{' '}
                  {editionDays
                    .filter((d) => selectedLinkDayIds.includes(d.id))
                    .map((d) => d.label?.trim() || `Day ${d.day_number}`)
                    .join(' + ') || 'None selected'}
                </div>
              )}

              {/* Password credentials */}
              <div className="bg-slate-50 border border-border rounded-lg p-3 text-xs select-none">
                <div className="flex justify-between items-center">
                  <span className="text-text-secondary font-semibold">Event Password:</span>
                  <code className="text-accent font-bold bg-sky-50 border border-sky-200 px-2 py-0.5 rounded font-mono text-[11px]">{generatedLinkPass}</code>
                </div>
              </div>
            </div>

            <div className="flex justify-end pt-2 border-t border-border/60">
              <Button variant="primary" size="sm" onClick={() => setIsLinkModalOpen(false)}>
                <span>Dismiss</span>
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* CSV Import Modal for Paid Vendor List */}
      <PaidVendorCsvImportModal
        isOpen={isCsvImportModalOpen}
        onClose={() => setIsCsvImportModalOpen(false)}
        activeEdition={activeEdition}
        importedBy={email || null}
        onImportComplete={() => {
          fetchPaidVendors();
          fetchVendors();
          fetchOverviewCounts();
          // Also refresh the Overview snapshot card (paidVendorCount + split indicators)
          fetchOverviewMetrics();
        }}
      />

      {/* CSV Import History Modal */}
      <PaidVendorImportHistoryModal
        isOpen={isImportHistoryOpen}
        onClose={() => setIsImportHistoryOpen(false)}
        onChanged={() => {
          fetchPaidVendors();
          fetchVendors();
          fetchOverviewCounts();
          fetchOverviewMetrics();
        }}
      />

      {/* Sync Survey Vendors to Paid Modal */}
      <SyncSurveyVendorsModal
        isOpen={isSyncVendorsModalOpen}
        onClose={() => setIsSyncVendorsModalOpen(false)}
        activeEdition={activeEdition}
        onSynced={() => {
          fetchPaidVendors();
          fetchVendors();
          fetchOverviewCounts();
          fetchOverviewMetrics();
        }}
      />

      {/* Interactive Form Simulator Modal */}
      {previewFormId && (
        <FormPreview
          isOpen={!!previewFormId}
          onClose={() => setPreviewFormId(null)}
          formName={formTemplates.find(t => t.id === previewFormId)?.name || ''}
          questions={formQuestions[previewFormId] || []}
        />
      )}

      {/* Duplicate Record Confirmation Modal */}
      {duplicatePrompt && (
        <DuplicateConfirmModal
          isOpen={duplicatePrompt.isOpen}
          vendorName={duplicatePrompt.vendorName}
          editionName={duplicatePrompt.editionName}
          onConfirm={duplicatePrompt.onConfirm}
          onCancel={duplicatePrompt.onCancel}
        />
      )}
    </AdminShell>
  );
}
