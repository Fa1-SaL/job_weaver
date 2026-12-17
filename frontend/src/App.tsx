import { useLayoutEffect, useState, useRef } from 'react';
import { DOMAIN_OPTIONS, WORKFLOWS, DomainOptions, FormActions, WordCount, WorkflowRail, ReviewHeading } from './components/Workspace';
import DOMPurify, { type Config } from 'dompurify';
import {
  ArrowRight, ArrowLeft, History, Link, Moon, Sun, FileText, Copy as CopyIcon, X, Archive, LoaderCircle
} from 'lucide-react';
import BooleanStringGenerator from './components/BooleanStringGenerator';

const LOCAL_API_URL = "http://127.0.0.1:8000";
const PRODUCTION_API_URL = "/api";

export function resolveApiUrl(
  configuredApiUrl?: string,
  isDevelopment = import.meta.env.DEV
) {
  const fallback = isDevelopment ? LOCAL_API_URL : PRODUCTION_API_URL;
  return (configuredApiUrl?.trim() || fallback).replace(/\/+$/, "");
}

const API_URL = resolveApiUrl(import.meta.env.VITE_API_URL);

export function shouldUseServerHistory(apiUrl: string) {
  return apiUrl !== PRODUCTION_API_URL;
}

const USE_SERVER_HISTORY = shouldUseServerHistory(API_URL);

const API_TOKEN_SESSION_KEY = 'job_weaver_api_token';
const API_CACHE_SCOPE_SESSION_KEY = 'job_weaver_api_cache_scope';
const CACHE_SCOPE_MARKER_KEY = 'job_weaver_cache_scope_v2';
const LAST_RUN_CACHE_KEY = 'job_weaver_last_run_v3';
const LEGACY_V2_LAST_RUN_CACHE_KEY = 'job_weaver_last_run_v2';
const LEGACY_LAST_RUN_CACHE_KEY = 'job_weaver_last_run';
const CURRENT_OUTPUT_VERSION = 'v4';
const DOMAIN_PAGE_OUTPUT_VERSION = `${CURRENT_OUTPUT_VERSION}.dp2`;
const HISTORY_CACHE_KEY = 'job_weaver_history_v2';
const LEGACY_HISTORY_CACHE_KEY = 'job_weaver_history';
const DETAIL_CACHE_PREFIX = 'jw_detail_v2_';
const LEGACY_DETAIL_CACHE_PREFIX = 'jw_detail_';
const LOCAL_CACHE_SCOPE = 'local';
const COLOR_THEME_STORAGE_KEY = 'job-weaver-color-theme';

type ColorTheme = 'light' | 'dark';

function getInitialColorTheme(): ColorTheme {
  try {
    const storedTheme = localStorage.getItem(COLOR_THEME_STORAGE_KEY);
    if (storedTheme === 'light' || storedTheme === 'dark') return storedTheme;
  } catch {
    // Fall through to the operating-system preference when storage is blocked.
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

const DEFAULT_CLIENT = 'micro1';
const DOMAIN_PAGES = new Set(DOMAIN_OPTIONS.map(page => page.id));

type OutputSelection = { inmail: boolean; jd: boolean };

const RICH_TEXT_SANITIZE_CONFIG: Config = {
  ALLOWED_TAGS: [
    'a', 'b', 'blockquote', 'br', 'code', 'div', 'em', 'h1', 'h2', 'h3',
    'h4', 'h5', 'h6', 'i', 'li', 'ol', 'p', 'pre', 's', 'span', 'strong',
    'u', 'ul'
  ],
  ALLOWED_ATTR: ['href', 'style', 'title'],
  ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|tel):|[^a-z]|[a-z0-9+.-]+(?:[^a-z0-9+.-:]|$))/i,
  ALLOW_ARIA_ATTR: false,
  ALLOW_DATA_ATTR: false
};

const SAFE_INLINE_STYLE_PROPERTIES = [
  'color',
  'font-weight',
  'text-decoration'
] as const;

const OUTPUT_HTML_FIELDS = [
  'jd',
  'email',
  'email_draft',
  'inmail_draft',
  'structuredJd',
  'emailTemplate'
] as const;

function sanitizeHtml(value: unknown) {
  if (typeof value !== 'string' || !value) return '';

  const purified = DOMPurify.sanitize(value, RICH_TEXT_SANITIZE_CONFIG);
  const template = document.createElement('template');
  template.innerHTML = purified;

  template.content.querySelectorAll<HTMLElement>('[style]').forEach(element => {
    const safeDeclarations: string[] = [];
    SAFE_INLINE_STYLE_PROPERTIES.forEach(property => {
      const propertyValue = element.style.getPropertyValue(property).trim();
      if (!propertyValue) return;
      const priority = element.style.getPropertyPriority(property);
      safeDeclarations.push(`${property}: ${propertyValue}${priority ? ` !${priority}` : ''}`);
    });

    if (safeDeclarations.length > 0) {
      element.setAttribute('style', safeDeclarations.join('; '));
    } else {
      element.removeAttribute('style');
    }
  });

  return template.innerHTML;
}

function sanitizeOutputPayload(payload: any) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return payload;
  const sanitized = { ...payload };
  OUTPUT_HTML_FIELDS.forEach(field => {
    if (typeof sanitized[field] === 'string') {
      sanitized[field] = sanitizeHtml(sanitized[field]);
    }
  });
  return sanitized;
}

function normalizeStringArray(value: unknown) {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

function normalizeCachedTitleText(value: unknown) {
  return typeof value === 'string' ? value : '';
}

function apiEndpoint(path: string) {
  return `${API_URL}${path}`;
}

function apiFetch(path: string, token: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  const normalizedToken = token.trim();
  if (normalizedToken) {
    headers.set('Authorization', `Bearer ${normalizedToken}`);
  }
  return fetch(apiEndpoint(path), { ...init, headers });
}

function readSessionApiToken() {
  try {
    return sessionStorage.getItem(API_TOKEN_SESSION_KEY) || '';
  } catch {
    return '';
  }
}

function persistSessionApiToken(token: string) {
  try {
    if (token) {
      sessionStorage.setItem(API_TOKEN_SESSION_KEY, token);
    } else {
      sessionStorage.removeItem(API_TOKEN_SESSION_KEY);
    }
  } catch (error) {
    console.warn('The API token could not be saved for this browser session.', error);
  }
}

function safeLocalStorageSet(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (error) {
    console.warn(`Local cache write failed for ${key}.`, error);
    return false;
  }
}

function removeLocalJobData() {
  const keys = new Set([
    LAST_RUN_CACHE_KEY,
    LEGACY_V2_LAST_RUN_CACHE_KEY,
    LEGACY_LAST_RUN_CACHE_KEY,
    HISTORY_CACHE_KEY,
    LEGACY_HISTORY_CACHE_KEY,
    CACHE_SCOPE_MARKER_KEY
  ]);

  try {
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index);
      if (key && (key.startsWith('job_weaver_') || key.startsWith('jw_detail_'))) {
        keys.add(key);
      }
    }
  } catch (error) {
    console.error('Could not enumerate all local Job Weaver data:', error);
  }

  keys.forEach(key => {
    try {
      localStorage.removeItem(key);
    } catch (error) {
      console.error(`Could not remove local cache key ${key}:`, error);
    }
  });
}

function removeLegacyLocalData() {
  try {
    const legacyLastRunKeys: string[] = [];
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index);
      if (key && (
        key === LEGACY_LAST_RUN_CACHE_KEY ||
        key === LEGACY_V2_LAST_RUN_CACHE_KEY ||
        key.startsWith(`${LEGACY_V2_LAST_RUN_CACHE_KEY}_`)
      )) {
        legacyLastRunKeys.push(key);
      }
    }
    legacyLastRunKeys.forEach(key => localStorage.removeItem(key));
    localStorage.removeItem(LEGACY_HISTORY_CACHE_KEY);
    const legacyDetailKeys: string[] = [];
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index);
      if (key?.startsWith(LEGACY_DETAIL_CACHE_PREFIX) && !key.startsWith(DETAIL_CACHE_PREFIX)) {
        legacyDetailKeys.push(key);
      }
    }
    legacyDetailKeys.forEach(key => localStorage.removeItem(key));
  } catch (error) {
    console.error('Could not remove legacy Job Weaver cache data:', error);
  }
}

function createCacheScope() {
  try {
    if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  } catch {
    return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }
}

function persistSessionCacheScope(scope: string | null) {
  try {
    if (scope) sessionStorage.setItem(API_CACHE_SCOPE_SESSION_KEY, scope);
    else sessionStorage.removeItem(API_CACHE_SCOPE_SESSION_KEY);
  } catch (error) {
    console.warn('The API cache scope could not be saved for this browser session.', error);
  }
}

function prepareCacheScope(token: string) {
  removeLegacyLocalData();
  const authenticated = Boolean(token.trim());
  let scope = LOCAL_CACHE_SCOPE;
  try {
    if (authenticated) {
      scope = sessionStorage.getItem(API_CACHE_SCOPE_SESSION_KEY) || createCacheScope();
      persistSessionCacheScope(scope);
    } else {
      persistSessionCacheScope(null);
    }

    const marker = localStorage.getItem(CACHE_SCOPE_MARKER_KEY);
    // No cache is trusted without the exact session/local identity marker.
    if (marker !== scope) {
      removeLocalJobData();
    }
    safeLocalStorageSet(CACHE_SCOPE_MARKER_KEY, scope);
  } catch (error) {
    console.error('Could not prepare the local Job Weaver cache scope:', error);
  }
  return scope;
}

function rotateCacheScope(token: string) {
  removeLocalJobData();
  const scope = token.trim() ? createCacheScope() : LOCAL_CACHE_SCOPE;
  persistSessionCacheScope(token.trim() ? scope : null);
  safeLocalStorageSet(CACHE_SCOPE_MARKER_KEY, scope);
  return scope;
}

function scopedCacheKey(baseKey: string, scope: string) {
  return scope === LOCAL_CACHE_SCOPE ? baseKey : `${baseKey}_${scope}`;
}

function detailCacheKey(itemId: string, scope: string) {
  return `${DETAIL_CACHE_PREFIX}${scope === LOCAL_CACHE_SCOPE ? '' : `${scope}_`}${itemId}`;
}

function readLocalHistory(scope: string) {
  try {
    const stored = localStorage.getItem(scopedCacheKey(HISTORY_CACHE_KEY, scope));
    if (!stored) return [];
    const parsed = JSON.parse(stored);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function normalizeOutputSelection(value: any): OutputSelection {
  return {
    inmail: value?.inmail !== false,
    jd: value?.jd !== false
  };
}

function outputSelectionsMatch(left: any, right: OutputSelection) {
  const normalized = normalizeOutputSelection(left);
  return normalized.inmail === right.inmail && normalized.jd === right.jd;
}

function normalizeRawJd(text: string) {
  return (text || "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .split("\n")
    .map(line => line.trim())
    .filter(Boolean)
    .join("\n");
}

function buildHistorySnippet(text: string) {
  const normalized = normalizeRawJd(text);
  return normalized.slice(0, 150) + (normalized.length > 150 ? "..." : "");
}

function isSafeJobUrl(value: string) {
  if (!value.trim()) return true;
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function apiErrorMessage(data: any, fallback: string) {
  const detail = data?.detail ?? data?.error;
  if (typeof detail === "string" && detail.trim()) return detail;
  if (Array.isArray(detail)) {
    const messages = detail.map(item => {
      if (typeof item === "string") return item;
      const message = typeof item?.msg === "string" ? item.msg : "";
      const location = Array.isArray(item?.loc)
        ? item.loc.filter((part: any) => part !== "body").join(".")
        : "";
      return location && message ? `${location}: ${message}` : message;
    }).filter(Boolean);
    if (messages.length > 0) return messages.join("; ");
  }
  if (detail && typeof detail === "object" && typeof detail.msg === "string") {
    return detail.msg;
  }
  return fallback;
}

function splitParts(text: string) {
  if (!text) return { prefix: "", suffix: "" };
  const parts = text.split("|");
  return {
    prefix: parts[0]?.trim() || "",
    suffix: parts.slice(1).join("|").trim()
  };
}

export default function App() {
  const [colorTheme, setColorTheme] = useState<ColorTheme>(getInitialColorTheme);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [client, setClient] = useState(DEFAULT_CLIENT);
  const [jobUrl, setJobUrl] = useState('');
  const [rawJd, setRawJd] = useState('');
  const [structuredJd, setStructuredJd] = useState('');
  const [emailTemplate, setEmailTemplate] = useState('');
  const [suggestedTitles, setSuggestedTitles] = useState('');
  const [subject, setSubject] = useState('');
  const [linkedinTitle, setLinkedinTitle] = useState('');
  const [skills, setSkills] = useState<string[]>([]);
  const [jobFunctions, setJobFunctions] = useState<string[]>([]);
  const [industries, setIndustries] = useState<string[]>([]);
  const [justifications, setJustifications] = useState<Record<string, string>>({});
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [mirrorSync, setMirrorSync] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadingStep, setLoadingStep] = useState("");
  const [isDomainView, setIsDomainView] = useState(false);
  const [domainPageSelection, setDomainPageSelection] = useState("crossing_hurdles");
  const [outputCheckmarks, setOutputCheckmarks] = useState<OutputSelection>({ inmail: true, jd: true });
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [historyItems, setHistoryItems] = useState<any[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [hoveredLinkUrl, setHoveredLinkUrl] = useState<string | null>(null);
  const [apiToken, setApiToken] = useState(readSessionApiToken);
  const [cacheScope, setCacheScope] = useState(() => prepareCacheScope(apiToken));

  const [lastRunData, setLastRunData] = useState<any>(() => {
    try {
      const saved = localStorage.getItem(scopedCacheKey(LAST_RUN_CACHE_KEY, cacheScope));
      return saved ? sanitizeOutputPayload(JSON.parse(saved)) : null;
    } catch (e) {
      return null;
    }
  });

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = colorTheme;
    document.documentElement.style.colorScheme = colorTheme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute(
      'content',
      colorTheme === 'dark' ? '#191b20' : '#f8f8f5'
    );
    try {
      localStorage.setItem(COLOR_THEME_STORAGE_KEY, colorTheme);
    } catch (error) {
      console.warn('The color theme preference could not be saved.', error);
    }
  }, [colorTheme]);

  const handleApiTokenChange = (token: string) => {
    if (token.trim() !== apiToken.trim()) {
      setCacheScope(rotateCacheScope(token));
      setLastRunData(null);
      setHistoryItems([]);
      setRawJd('');
      setJobUrl('');
      setStructuredJd('');
      setEmailTemplate('');
      setSuggestedTitles('');
      setSubject('');
      setLinkedinTitle('');
      setSkills([]);
      setJobFunctions([]);
      setIndustries([]);
      setJustifications({});
      setError(null);
      setStep(1);
    }
    setApiToken(token);
    persistSessionApiToken(token);
  };


  const fetchHistory = async () => {
    try {
      setLoadingHistory(true);
      const localHist = readLocalHistory(cacheScope);
      setHistoryItems(localHist);

      // The public Vercel proxy deliberately exposes generation only. Keeping
      // history in this browser prevents one visitor from reading or deleting
      // another visitor's stored job descriptions through a shared API token.
      if (!USE_SERVER_HISTORY) return;

      const res = await apiFetch("/history", apiToken);
      const data = await res.json();
      if (res.ok === false || !data.success) {
        throw new Error(apiErrorMessage(data, "Could not fetch history."));
      }
      if (data.success && Array.isArray(data.history)) {
        const map = new Map();
        [...data.history, ...localHist].forEach((it: any) => {
          if (it && it.id && !map.has(it.id)) map.set(it.id, it);
        });
        const merged = Array.from(map.values()).sort((a: any, b: any) =>
          new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime()
        );
        setHistoryItems(merged);
        safeLocalStorageSet(scopedCacheKey(HISTORY_CACHE_KEY, cacheScope), JSON.stringify(merged));
      }
    } catch (e) {
      console.error("Error fetching history from backend, showing local cache:", e);
    } finally {
      setLoadingHistory(false);
    }
  };

  const loadHistoryItem = async (itemId: string) => {
    try {
      setLoadingStep("Opening saved drafts…");
      setStep(2);
      setShowHistoryModal(false);
      let payload: any = null;

      if (USE_SERVER_HISTORY) {
        try {
          const res = await apiFetch(`/history/${encodeURIComponent(itemId)}`, apiToken);
          const data = await res.json();
          if (res.ok !== false && data.success && data.data) {
            let cachedSelection: any = outputCheckmarks;
            const existingDetail = localStorage.getItem(detailCacheKey(itemId, cacheScope));
            if (existingDetail) {
              try {
                cachedSelection = JSON.parse(existingDetail)?._output_selection || outputCheckmarks;
              } catch (e) { }
            }
            payload = sanitizeOutputPayload({
              ...data.data,
              _output_selection: normalizeOutputSelection(data.data._output_selection || cachedSelection)
            });
            safeLocalStorageSet(detailCacheKey(itemId, cacheScope), JSON.stringify(payload));
          }
        } catch (err) {
          console.error("Backend fetch failed, checking localStorage detail...");
        }
      }

      if (!payload) {
        const localDetailStr = localStorage.getItem(detailCacheKey(itemId, cacheScope));
        if (localDetailStr) {
          try {
            payload = sanitizeOutputPayload(JSON.parse(localDetailStr));
            safeLocalStorageSet(detailCacheKey(itemId, cacheScope), JSON.stringify(payload));
          } catch (e) { }
        }
      }

      if (payload) {
        const restoredRawJd = typeof payload._raw_jd === "string" ? payload._raw_jd : rawJd;
        const restoredJobUrl = typeof payload._url === "string" ? payload._url : jobUrl;
        const restoredSelection = normalizeOutputSelection(payload._output_selection || outputCheckmarks);
        const restoredClient = DOMAIN_PAGES.has(payload._client) ? "domain_page" : (payload._client || client);

        setRawJd(restoredRawJd);
        setJobUrl(restoredJobUrl);
        setOutputCheckmarks(restoredSelection);
        // Keep the original client on the cached run so a retired target's output
        // cannot be reused for a new request under the default client.
        setClient(WORKFLOWS.some(target => target.id === restoredClient) ? restoredClient : DEFAULT_CLIENT);
        if (DOMAIN_PAGES.has(payload._client)) {
          setDomainPageSelection(payload._client);
        }

        const loadedTitles = normalizeStringArray(payload.titles);
        const loadedSkills = normalizeStringArray(payload.skills);
        const loadedFunctions = normalizeStringArray(payload.job_functions);
        const loadedIndustries = normalizeStringArray(payload.industries);

        setStructuredJd(payload.jd || "");
        setEmailTemplate(payload.email || payload.inmail_draft || "");
        setSuggestedTitles(loadedTitles.join("\n"));
        setSubject(payload.subject || "");
        setLinkedinTitle(payload.linkedin_title || "");
        setSkills(loadedSkills);
        setJobFunctions(loadedFunctions);
        setIndustries(loadedIndustries);
        setJustifications(payload.justifications || {});
        setIsDomainView(payload.is_domain_page || DOMAIN_PAGES.has(payload._client) || payload._client === "domain_page");

        const restoredRun = {
          rawJd: restoredRawJd,
          jobUrl: restoredJobUrl,
          client: restoredClient,
          domainPageSelection: DOMAIN_PAGES.has(payload._client) ? payload._client : domainPageSelection,
          outputCheckmarks: restoredSelection,
          structuredJd: payload.jd || "",
          emailTemplate: payload.email || payload.inmail_draft || "",
          suggestedTitles: loadedTitles.join("\n"),
          subject: payload.subject || "",
          linkedinTitle: payload.linkedin_title || "",
          skills: loadedSkills,
          jobFunctions: loadedFunctions,
          industries: loadedIndustries,
          justifications: payload.justifications || {},
          isDomainView: payload.is_domain_page || DOMAIN_PAGES.has(payload._client),
          outputVersion: payload.version || ""
        };
        setLastRunData(restoredRun);
        safeLocalStorageSet(scopedCacheKey(LAST_RUN_CACHE_KEY, cacheScope), JSON.stringify(restoredRun));

        setStep(3);
      } else {
        showToast("Could not load history item.");
        setStep(1);
      }
    } catch (e) {
      console.error(e);
      showToast("Error loading history item.");
      setStep(1);
    }
  };

  const clearHistory = async () => {
    const keysToRemove = new Set([
      HISTORY_CACHE_KEY,
      LEGACY_HISTORY_CACHE_KEY,
      LAST_RUN_CACHE_KEY,
      LEGACY_V2_LAST_RUN_CACHE_KEY,
      LEGACY_LAST_RUN_CACHE_KEY
    ]);
    let localCleanupFailed = false;

    try {
      for (let index = 0; index < localStorage.length; index++) {
        const key = localStorage.key(index);
        if (key && (key.startsWith("job_weaver_") || key.startsWith("jw_detail_"))) {
          keysToRemove.add(key);
        }
      }
    } catch (error) {
      localCleanupFailed = true;
      console.error('Could not enumerate all local Job Weaver data:', error);
    }

    keysToRemove.forEach(key => {
      try {
        localStorage.removeItem(key);
      } catch (error) {
        localCleanupFailed = true;
        console.error(`Could not remove local cache key ${key}:`, error);
      }
    });
    setHistoryItems([]);
    setLastRunData(null);
    safeLocalStorageSet(CACHE_SCOPE_MARKER_KEY, cacheScope);

    let serverError: Error | null = null;
    if (USE_SERVER_HISTORY) {
      try {
        const res = await apiFetch("/history", apiToken, { method: "DELETE" });
        const data = await res.json();
        if (res.ok === false || !data.success) {
          throw new Error(apiErrorMessage(data, "Could not clear server history."));
        }
      } catch (error: any) {
        serverError = error instanceof Error
          ? error
          : new Error("Could not clear server history.");
        console.error("Error clearing server history:", error);
      }
    }

    if (serverError) {
      showToast(`Local history cleared, but server history could not be cleared: ${serverError.message}`);
    } else if (localCleanupFailed) {
      showToast(USE_SERVER_HISTORY
        ? "Server history cleared, but some local cache data could not be removed."
        : "Some local history data could not be removed.");
    } else {
      showToast("Draft history cleared");
    }
  };

  const persistGeneratedHistory = async (
    data: any,
    effectiveClient: string,
    selection: OutputSelection
  ) => {
    const sanitizedData = sanitizeOutputPayload(data);
    const detail = {
      ...sanitizedData,
      _raw_jd: rawJd,
      _url: jobUrl,
      _client: effectiveClient,
      _output_selection: selection
    };
    let itemId = sanitizedData._id || sanitizedData.id;

    if (itemId) {
      try {
        safeLocalStorageSet(detailCacheKey(itemId, cacheScope), JSON.stringify(detail));
      } catch (e) {
        console.error("Generated output could not be saved locally:", e);
      }

      const structuredRole = sanitizedData.structured_data?.role;
      const summary = {
        id: itemId,
        timestamp: new Date().toISOString(),
        client: effectiveClient,
        role: typeof structuredRole === "string" ? structuredRole : "",
        url: jobUrl,
        raw_jd_snippet: buildHistorySnippet(rawJd)
      };
      const localHistory = readLocalHistory(cacheScope);
      const updatedHistory = [
        summary,
        ...localHistory.filter((item: any) => item?.id !== itemId)
      ].slice(0, 100);
      safeLocalStorageSet(
        scopedCacheKey(HISTORY_CACHE_KEY, cacheScope),
        JSON.stringify(updatedHistory)
      );
      setHistoryItems(updatedHistory);
      return;
    }

    if (!USE_SERVER_HISTORY) return;

    try {
      const res = await apiFetch("/history", apiToken);
      const historyData = await res.json();
      if (res.ok === false || !historyData.success || !Array.isArray(historyData.history)) {
        throw new Error(apiErrorMessage(historyData, "Could not sync local history."));
      }

      const localStr = localStorage.getItem(scopedCacheKey(HISTORY_CACHE_KEY, cacheScope));
      let localHistory: any[] = [];
      if (localStr) {
        try {
          const parsed = JSON.parse(localStr);
          localHistory = Array.isArray(parsed) ? parsed : [];
        } catch (e) { }
      }

      const historyMap = new Map<string, any>();
      [...historyData.history, ...localHistory].forEach((item: any) => {
        if (item?.id && !historyMap.has(item.id)) historyMap.set(item.id, item);
      });
      const mergedHistory = Array.from(historyMap.values()).sort((a: any, b: any) =>
        new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime()
      );
      safeLocalStorageSet(scopedCacheKey(HISTORY_CACHE_KEY, cacheScope), JSON.stringify(mergedHistory));
      setHistoryItems(mergedHistory);

      const expectedSnippet = buildHistorySnippet(rawJd);
      const matchingItem = historyData.history.find((item: any) =>
        item?.client === effectiveClient &&
        (item?.url || "").trim() === jobUrl.trim() &&
        item?.raw_jd_snippet === expectedSnippet
      );
      itemId = matchingItem?.id;
    } catch (e) {
      console.error("Generated output could not be synced to local history:", e);
    }

    if (itemId) {
      try {
        safeLocalStorageSet(detailCacheKey(itemId, cacheScope), JSON.stringify(detail));
      } catch (e) {
        console.error("Generated output could not be saved locally:", e);
      }
    }
  };

  const showToast = (message: string) => {
    setToastMessage(message);
    const timeout = (window as any)._toastTimeout;
    if (timeout) clearTimeout(timeout);
    (window as any)._toastTimeout = setTimeout(() => {
      setToastMessage(null);
    }, 2000);
  };

  const copyToClipboard = async (text: string, label?: string) => {
    try {
      if (text) {
        await navigator.clipboard.writeText(text);
        showToast(label ? `Copied ${label}` : "Copied to clipboard");
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleSubjectChange = (e: any) => {
    const val = e.target.value;
    setSubject(val);
    if (mirrorSync) {
      const { prefix: newPrefix } = splitParts(val);
      if (!newPrefix) return;
      setLinkedinTitle(prev => {
        if (!prev) return prev;
        const { prefix: oldPrefix, suffix } = splitParts(prev);
        if (oldPrefix === newPrefix) return prev;
        return suffix ? `${newPrefix} | ${suffix}` : newPrefix;
      });
    }
  };

  const handleLinkedinChange = (e: any) => {
    const val = e.target.value;
    setLinkedinTitle(val);
    if (mirrorSync) {
      const { prefix: newPrefix } = splitParts(val);
      if (!newPrefix) return;
      setSubject(prev => {
        if (!prev) return prev;
        const { prefix: oldPrefix, suffix } = splitParts(prev);
        if (oldPrefix === newPrefix) return prev;
        return suffix ? `${newPrefix} | ${suffix}` : newPrefix;
      });
    }
  };

  const jdRef = useRef<HTMLDivElement>(null);
  const emailRef = useRef<HTMLDivElement>(null);

  const handleGenerate = async () => {
    if (!rawJd.trim()) {
      setError('Please paste the job description. The job link is optional.');
      return;
    }
    if (!isSafeJobUrl(jobUrl)) {
      setError('Please enter a valid job link beginning with http:// or https://.');
      return;
    }

    const effectiveClient = client === "domain_page" ? domainPageSelection : client;
    const currentSelection = { ...outputCheckmarks };

    if (lastRunData &&
      lastRunData.outputVersion === (client === 'domain_page' ? DOMAIN_PAGE_OUTPUT_VERSION : CURRENT_OUTPUT_VERSION) &&
      typeof lastRunData.rawJd === "string" &&
      lastRunData.rawJd.trim() === rawJd.trim() &&
      (lastRunData.jobUrl || "").trim() === jobUrl.trim() &&
      lastRunData.client === client &&
      outputSelectionsMatch(lastRunData.outputCheckmarks, currentSelection) &&
      (client !== "domain_page" || lastRunData.domainPageSelection === domainPageSelection)) {
      const loadedTitles = normalizeCachedTitleText(lastRunData.suggestedTitles);
      const loadedSkills = normalizeStringArray(lastRunData.skills);
      const loadedFunctions = normalizeStringArray(lastRunData.jobFunctions);
      const loadedIndustries = normalizeStringArray(lastRunData.industries);

      setStructuredJd(lastRunData.structuredJd || "");
      setEmailTemplate(lastRunData.emailTemplate || "");
      setSuggestedTitles(loadedTitles);
      setSubject(lastRunData.subject || "");
      setLinkedinTitle(lastRunData.linkedinTitle || "");
      setSkills(loadedSkills);
      setJobFunctions(loadedFunctions);
      setIndustries(loadedIndustries);
      setJustifications(lastRunData.justifications || {});
      setIsDomainView(lastRunData.isDomainView);
      setStep(3);
      showToast("Opened saved drafts");
      return;
    }

    setStep(2);
    setError(null);
    setLoadingStep("Reading the job description…");

    const t1 = setTimeout(() => {
      setLoadingStep("Preparing drafts…");
    }, 1200);

    const t2 = setTimeout(() => {
      setLoadingStep("Preparing drafts…");
    }, 2400);

    try {
      const res = await apiFetch("/parse-jd", apiToken, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          raw_jd: rawJd,
          url: jobUrl.trim(),
          client: effectiveClient,
          output_selection: client === "domain_page" ? currentSelection : null
        })
      });

      let data: any;
      try {
        data = await res.json();
      } catch {
        const status = Number.isFinite(res.status) ? ` (HTTP ${res.status})` : "";
        throw new Error(
          `The Job Weaver API returned an unreadable response${status}. ` +
          `Make sure the backend is running at ${API_URL}.`
        );
      }
      if (res.ok === false || !data?.success) {
        throw new Error(apiErrorMessage(data, "The server could not process this job description."));
      }
      data = sanitizeOutputPayload(data);

      const loadedTitles = normalizeStringArray(data.titles);
      const loadedSkills = normalizeStringArray(data.skills);
      const loadedFunctions = normalizeStringArray(data.job_functions);
      const loadedIndustries = normalizeStringArray(data.industries);

      setStructuredJd(data.jd || "");
      setEmailTemplate(data.email || data.inmail_draft || "");
      setSuggestedTitles(loadedTitles.join("\n"));
      setSubject(data.subject || "");
      setLinkedinTitle(data.linkedin_title || "");
      setSkills(loadedSkills);
      setJobFunctions(loadedFunctions);
      setIndustries(loadedIndustries);
      setJustifications(data.justifications || {});
      setIsDomainView(data.is_domain_page || DOMAIN_PAGES.has(effectiveClient) || client === "domain_page");

      const runData = {
        rawJd,
        jobUrl,
        client,
        domainPageSelection,
        outputCheckmarks: currentSelection,
        structuredJd: data.jd || "",
        emailTemplate: data.email || data.inmail_draft || "",
        suggestedTitles: loadedTitles.join("\n"),
        subject: data.subject || "",
        linkedinTitle: data.linkedin_title || "",
        skills: loadedSkills,
        jobFunctions: loadedFunctions,
        industries: loadedIndustries,
        justifications: data.justifications || {},
        isDomainView: data.is_domain_page || DOMAIN_PAGES.has(effectiveClient) || client === "domain_page",
        outputVersion: data.version || ""
      };
      setLastRunData(runData);
      safeLocalStorageSet(scopedCacheKey(LAST_RUN_CACHE_KEY, cacheScope), JSON.stringify(runData));

      clearTimeout(t1);
      clearTimeout(t2);
      setStep(3);
      void persistGeneratedHistory(data, effectiveClient, currentSelection);
    } catch (err: any) {
      clearTimeout(t1);
      clearTimeout(t2);
      setError(err.message || "Error processing your request.");
      setStep(1);
    }
  };

  const copyHtml = async (html: string, label?: string) => {
    try {
      const sanitizedHtml = sanitizeHtml(html);
      const blob = new Blob([sanitizedHtml], { type: "text/html" });
      const data = [new ClipboardItem({ "text/html": blob })];
      await navigator.clipboard.write(data);
      showToast(label ? `Copied ${label}` : "Copied to clipboard");
    } catch (e) {
      console.error(e);
      showToast("Could not copy this output.");
    }
  };
  const historyDialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    if (showHistoryModal && historyDialog.current && !historyDialog.current.open) {
      const dialog = historyDialog.current;
      dialog.showModal();
      return () => dialog.close();
    }
  }, [showHistoryModal]);

  return (
    <div className="layout-root">

      {step !== 2 && (
        <nav className="nav-top" aria-label="Workspace"><div className="nav-inner">
          <div className="nav-left">
            <button type="button" className="logo logo-button" onClick={() => setStep(1)} title="Return to job details"><span className="woven-mark" aria-hidden="true"><i /><i /><i /></span>Job Weaver</button>
            <span className="logo-sub">Crossing Hurdles</span>
          </div>

          <div className="nav-right">
            <button
              type="button"
              className="btn-ghost-box theme-toggle"
              onClick={() => setColorTheme(theme => theme === 'dark' ? 'light' : 'dark')}
              aria-label="Dark mode"
              aria-pressed={colorTheme === 'dark'}
              title={`Switch to ${colorTheme === 'dark' ? 'light' : 'dark'} mode`}
            >
              {colorTheme === 'dark'
                ? <Sun className="w-4 h-4" aria-hidden="true" />
                : <Moon className="w-4 h-4" aria-hidden="true" />}
            </button>
            <button
              className="btn-ghost-box"
              onClick={() => {
                setShowHistoryModal(true);
                fetchHistory();
              }}
              title="View previous drafts"
            >
              <History className="w-4 h-4 text-slate-600" />
              History
            </button>
            {step === 1 && client !== 'boolean_string' && lastRunData && (
                  <button
                    className="btn-back"
                    onClick={() => {
                      const loadedTitles = normalizeCachedTitleText(lastRunData.suggestedTitles);
                      const loadedSkills = normalizeStringArray(lastRunData.skills);
                      const loadedFunctions = normalizeStringArray(lastRunData.jobFunctions);
                      const loadedIndustries = normalizeStringArray(lastRunData.industries);

                      setStructuredJd(lastRunData.structuredJd || "");
                      setEmailTemplate(lastRunData.emailTemplate || "");
                      setSuggestedTitles(loadedTitles);
                      setSubject(lastRunData.subject || "");
                      setLinkedinTitle(lastRunData.linkedinTitle || "");
                      setSkills(loadedSkills);
                      setJobFunctions(loadedFunctions);
                      setIndustries(loadedIndustries);
                      setJustifications(lastRunData.justifications || {});
                      setIsDomainView(lastRunData.isDomainView);
                      setOutputCheckmarks(normalizeOutputSelection(lastRunData.outputCheckmarks));
                      setStep(3);
                      showToast("Opened previous drafts");
                    }}
                    title="Forward to Output"
                  >
                    Forward <ArrowRight className="w-4 h-4" />
                  </button>
            )}
            {step === 3 && (
                <button className="btn-back" onClick={() => setStep(1)}>
                  <ArrowLeft className="w-4 h-4" /> Back to input
                </button>
            )}
          </div>
        </div></nav>
      )}

      <main className="main-content">

        {step === 1 && (
          <div className="wizard-input-view">
            <WorkflowRail client={client} select={setClient} selection={outputCheckmarks} />
            <section className="editor-sheet" aria-labelledby="source-title">
              <div className="sheet-heading">
                <h2 id="source-title"><FileText aria-hidden="true" />Job details</h2>
                {client !== 'boolean_string' && <span className="step-label">Step 1 of 2</span>}
              </div>
              <div className="sheet-body">
                {client === 'domain_page' && (
                  <DomainOptions page={domainPageSelection} setPage={setDomainPageSelection} selection={outputCheckmarks}
                    toggle={key => {
                      const other = key === 'jd' ? 'inmail' : 'jd';
                      if (outputCheckmarks[key] && !outputCheckmarks[other]) {
                        showToast('Select at least one output.');
                        return;
                      }
                      setOutputCheckmarks({ ...outputCheckmarks, [key]: !outputCheckmarks[key] });
                    }}
                  />
                )}
                {client === 'boolean_string' ? (
                  <BooleanStringGenerator
                    key={cacheScope}
                    generate={async (description, signal) => {
                      const response = await apiFetch('/generate-boolean', apiToken, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ raw_jd: description }),
                        signal
                      });
                      let data: any;
                      try {
                        data = await response.json();
                      } catch {
                        throw new Error('The server returned an unreadable response. Please try again.');
                      }
                      if (!response.ok || !data?.success) {
                        throw new Error(apiErrorMessage(data, 'Could not generate a Boolean string. Please try again.'));
                      }
                      if (typeof data.boolean_string !== 'string' || !data.boolean_string.trim()) {
                        throw new Error('The server returned an empty Boolean string. Please try again.');
                      }
                      return data.boolean_string;
                    }}
                  />
                ) : (
                  <form onSubmit={event => { event.preventDefault(); void handleGenerate(); }}>
                    <label className="input-label" htmlFor="job-url">Job link <span className="label-note">(optional)</span></label>
                    <div className="input-with-icon">
                      <Link aria-hidden="true" />
                      <input id="job-url" type="url" className="input-field-clean" placeholder="https://"
                        value={jobUrl} onChange={event => setJobUrl(event.target.value)} />
                    </div>
                    <div className="field-heading">
                      <label className="input-label" htmlFor="raw-job-description">Job description</label>
                      <WordCount text={rawJd} />
                    </div>
                    <textarea id="raw-job-description" className="input-field-clean textarea-large"
                      placeholder="Paste the role, responsibilities, and requirements here…" value={rawJd}
                      onChange={event => setRawJd(event.target.value)}
                      onKeyDown={event => {
                        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                          event.preventDefault();
                          void handleGenerate();
                        }
                      }}
                    />
                    {error && <p className="error-text" role="alert">{error}</p>}
                    <FormActions clear={() => { setRawJd(''); setJobUrl(''); setError(null); }} />
                  </form>
                )}
              </div>
            </section>
          </div>
        )}

        {step === 2 && (
          <div className="wizard-processing-view" role="status">
            <LoaderCircle className="spinner" aria-hidden="true" />
            <h1>{loadingStep}</h1>
          </div>
        )}

        {step === 3 && <ReviewHeading />}
        {step === 3 && (
          <div
            className="wizard-output-view"
            onMouseOver={(e) => {
              const target = (e.target as HTMLElement).closest('a');
              if (target && target.href) {
                setHoveredLinkUrl(target.href);
              }
            }}
            onMouseOut={(e) => {
              const target = (e.target as HTMLElement).closest('a');
              if (target) {
                setHoveredLinkUrl(null);
              }
            }}
            onClick={(e) => {
              const target = (e.target as HTMLElement).closest('a');
              if (target && target.href && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                window.open(target.href, '_blank', 'noopener,noreferrer');
              }
            }}
          >

            <div className="output-col-left">
              <p className="review-step">Step 2 of 2</p>
              {(!isDomainView || outputCheckmarks.inmail) && (
                <div className="output-section">
                  <div className="section-header">
                    <div>
                      <h3>{isDomainView ? "InMail draft" : "Outreach email"}</h3>
                    </div>
                    <div className="header-actions">
                      <label className="mirror-toggle">
                        <input
                          type="checkbox"
                          checked={mirrorSync}
                          onChange={(e) => setMirrorSync(e.target.checked)}
                        />
                        Mirror prefix
                      </label>
                      <button
                        className="btn-primary-box"
                        onClick={() => copyHtml(emailRef.current?.innerHTML ?? emailTemplate, isDomainView ? "InMail draft" : "template")}
                      >
                        <CopyIcon /> {isDomainView ? "Copy InMail" : "Copy email"}
                      </button>
                    </div>
                  </div>

                  {subject && (
                    <div className="metadata-row">
                      <div className="metadata-field">
                        <div className="mini-title metadata-label">Subject line</div>
                        <input
                          value={subject}
                          onChange={handleSubjectChange}
                          aria-label="Email subject line"
                          className="metadata-input"
                        />
                      </div>
                      <button className="btn-ghost-box" onClick={() => copyToClipboard(subject, "subject")} title="Copy Subject">
                        <CopyIcon /> Copy
                      </button>
                    </div>
                  )}

                  <div className="card output-card">
                    <div
                      className="rich-text-content"
                      ref={emailRef}
                      contentEditable
                      suppressContentEditableWarning
                      role="textbox"
                      aria-label={isDomainView ? "Editable InMail draft" : "Editable outreach email"}
                      style={{ whiteSpace: 'normal' }}
                      dangerouslySetInnerHTML={{ __html: sanitizeHtml(emailTemplate || "<p>No data</p>") }}
                    />
                  </div>
                </div>
              )}

              {(!isDomainView || outputCheckmarks.jd) && (
                <div className="output-section">
                  <div className="section-header">
                    <div>
                      <h3>Job description</h3>
                    </div>
                    <div className="header-actions">
                      <button
                        className="btn-primary-box"
                        onClick={() => copyHtml(jdRef.current?.innerHTML ?? structuredJd, "JD")}
                      >
                        <CopyIcon /> Copy JD
                      </button>
                    </div>
                  </div>

                  {linkedinTitle && (
                    <div className="metadata-row">
                      <div className="metadata-field">
                        <div className="mini-title metadata-label">LinkedIn title</div>
                        <input
                          value={linkedinTitle}
                          onChange={handleLinkedinChange}
                          aria-label="LinkedIn title"
                          className="metadata-input"
                        />
                      </div>
                      <button className="btn-ghost-box" onClick={() => copyToClipboard(linkedinTitle, "LinkedIn title")} title="Copy LinkedIn Title">
                        <CopyIcon /> Copy
                      </button>
                    </div>
                  )}
                  <div className="card output-card">
                    <div
                      className="rich-text-content"
                      ref={jdRef}
                      contentEditable
                      suppressContentEditableWarning
                      role="textbox"
                      aria-label="Editable job description"
                      style={{ whiteSpace: 'normal' }}
                      dangerouslySetInnerHTML={{ __html: sanitizeHtml(structuredJd || "<p>No data</p>") }}
                    />
                  </div>
                </div>
              )}
            </div>

            <aside className="output-col-right">
              {(suggestedTitles || industries.length || jobFunctions.length || skills.length) ? <p className="targeting-hint">Select a term to copy it</p> : null}
              {/* 1. SUGGESTED TITLES */}
              {suggestedTitles && (
                <div className="card gray-card">
                  <div className="mini-title">Suggested titles</div>
                  <div className="tag-list">
                    {suggestedTitles.split("\n").filter(Boolean).map((t: string, i: number) => {
                      const cleanT = t.replace(/^- /, '').trim();
                      return (
                        <button
                          type="button"
                          key={i}
                          className="clickable-pill"
                          onClick={() => copyToClipboard(cleanT, "title")}
                          title={justifications[cleanT] || "Alternative job title matching role requirements."}
                        >
                          {cleanT}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 2. INDUSTRIES */}
              {industries && industries.length > 0 && (
                <div className="card gray-card">
                  <div className="mini-title">Industries</div>
                  <div className="tag-list">
                    {industries.map((s: string, i: number) => (
                      <button
                        type="button"
                        key={i}
                        className="clickable-pill"
                        onClick={() => copyToClipboard(s, "industry")}
                        title={justifications[s] || "Industry sector relevant to the role's domain."}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* 3. JOB FUNCTIONS */}
              {jobFunctions && jobFunctions.length > 0 && (
                <div className="card gray-card">
                  <div className="mini-title">Job functions</div>
                  <div className="tag-list">
                    {jobFunctions.map((s: string, i: number) => (
                      <button
                        type="button"
                        key={i}
                        className="clickable-pill"
                        onClick={() => copyToClipboard(s, "job function")}
                        title={justifications[s] || "Core function related to the primary responsibilities."}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* 4. TARGET SKILLS */}
              {skills && skills.length > 0 && (
                <div className="card gray-card">
                  <div className="mini-title">Target skills</div>
                  <div className="tag-list">
                    {skills.map((s: string, i: number) => (
                      <button
                        type="button"
                        key={i}
                        className="clickable-pill"
                        onClick={() => copyToClipboard(s, "skill")}
                        title={justifications[s] || "Technical skill or framework required for the role."}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </aside>

            {hoveredLinkUrl && (
              <div className="link-preview">
                {hoveredLinkUrl}
              </div>
            )}
          </div>
        )}
      </main>

      {toastMessage && !showHistoryModal && (
        <div className="toast-notification" role="status">
          {toastMessage}
        </div>
      )}

      {showHistoryModal && (
        <dialog ref={historyDialog} aria-modal="true" aria-labelledby="history-dialog-title" className="history-dialog"
          onCancel={() => setShowHistoryModal(false)}
          onClick={event => { if (event.target === event.currentTarget) setShowHistoryModal(false); }}>
          <div className="dialog-content">
            <header className="dialog-header">
              <h2 id="history-dialog-title">Draft history</h2>
              <div className="header-actions">
                {historyItems.length > 0 && <button className="btn-ghost danger" onClick={clearHistory}>Clear all</button>}
                <button className="icon-button" onClick={() => setShowHistoryModal(false)} aria-label="Close history"><X /></button>
              </div>
            </header>
            {toastMessage && <p className="dialog-status" role="status">{toastMessage}</p>}
            <div className="dialog-body">
              {loadingHistory ? <p className="history-empty">Loading drafts…</p> : historyItems.length === 0 ? (
                <div className="history-empty"><Archive aria-hidden="true" /><h3>No drafts yet</h3><p>Your generated drafts will appear here.</p></div>
              ) : (
                <ul className="history-list">
                  {historyItems.map(item => (
                    <li key={item.id}>
                      <div className="history-detail">
                        <div className="history-meta">{[...WORKFLOWS, ...DOMAIN_OPTIONS].find(option => option.id === item.client)?.name || item.client} · {new Date(item.timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</div>
                        <h3>{item.role || 'Untitled job'}</h3>
                        <p>{item.raw_jd_snippet || item.url}</p>
                      </div>
                      <button className="btn-ghost-box" onClick={() => loadHistoryItem(item.id)}>Open draft <ArrowRight /></button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </dialog>
      )}
    </div>
  );
}
