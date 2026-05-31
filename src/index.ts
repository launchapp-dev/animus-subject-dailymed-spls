import { definePlugin, PluginKind, type Subject, type SubjectBackend, type SubjectListParams, type SubjectStatus } from "@launchapp-dev/animus-plugin-sdk";

const NAME = "animus-subject-dailymed-spls";
const VERSION = "0.1.0";
const SUBJECT_KIND = "dailymed.spl";
const DEFAULT_API_URL = "https://dailymed.nlm.nih.gov/dailymed/services/v2/spls.json";
const DEFAULT_DRUG_NAME = "aspirin";
const DEFAULT_NAME_TYPE = "both";
const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 100;

interface Config {
  apiUrl: string;
  drugName: string;
  nameType: string;
  query?: string;
  documentType?: string;
  marketingCategory?: string;
  boxedWarning?: string;
  page: number;
  limit: number;
}

interface DailyMedResponse {
  metadata?: {
    db_published_date?: string;
    elements_per_page?: number;
    current_url?: string;
    next_page_url?: string;
    total_elements?: number;
    total_pages?: number;
    current_page?: number;
    previous_page?: string | number | null;
    previous_page_url?: string | null;
    next_page?: number | string | null;
  };
  data?: RawSpl[];
}

interface RawSpl {
  setid?: string;
  spl_version?: number;
  title?: string;
  published_date?: string;
  document_type?: string;
  marketing_category?: string;
  dea_schedule_code?: string;
  boxed_warning?: boolean | string;
  [key: string]: unknown;
}

interface DailyMedSpl {
  setId: string;
  splVersion?: number;
  title: string;
  publishedDate: string;
  documentType?: string;
  marketingCategory?: string;
  deaScheduleCode?: string;
  boxedWarning?: boolean | string;
  dbPublishedDate?: string;
  sourceUrl?: string;
  raw: RawSpl;
}

const MONTHS: Record<string, number> = {
  january: 0,
  jan: 0,
  february: 1,
  feb: 1,
  march: 2,
  mar: 2,
  april: 3,
  apr: 3,
  may: 4,
  june: 5,
  jun: 5,
  july: 6,
  jul: 6,
  august: 7,
  aug: 7,
  september: 8,
  sep: 8,
  sept: 8,
  october: 9,
  oct: 9,
  november: 10,
  nov: 10,
  december: 11,
  dec: 11,
};

const TZ_OFFSETS_MINUTES: Record<string, number> = {
  UTC: 0,
  GMT: 0,
  EST: -300,
  EDT: -240,
  CST: -360,
  CDT: -300,
  MST: -420,
  MDT: -360,
  PST: -480,
  PDT: -420,
};

function optionalEnv(name: string): string | undefined {
  const raw = process.env[name]?.trim();
  return raw === "" ? undefined : raw;
}

function readPositiveInt(raw: string | undefined, fallback: number, max: number): number {
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value < 1) return fallback;
  return Math.min(value, max);
}

function readConfig(): Config {
  return {
    apiUrl: optionalEnv("DAILYMED_SPLS_API_URL") ?? DEFAULT_API_URL,
    drugName: optionalEnv("DAILYMED_SPLS_DRUG_NAME") ?? DEFAULT_DRUG_NAME,
    nameType: optionalEnv("DAILYMED_SPLS_NAME_TYPE") ?? DEFAULT_NAME_TYPE,
    query: optionalEnv("DAILYMED_SPLS_QUERY"),
    documentType: optionalEnv("DAILYMED_SPLS_DOCUMENT_TYPE"),
    marketingCategory: optionalEnv("DAILYMED_SPLS_MARKETING_CATEGORY"),
    boxedWarning: optionalEnv("DAILYMED_SPLS_BOXED_WARNING"),
    page: readPositiveInt(optionalEnv("DAILYMED_SPLS_PAGE"), DEFAULT_PAGE, Number.MAX_SAFE_INTEGER),
    limit: readPositiveInt(optionalEnv("DAILYMED_SPLS_LIMIT"), DEFAULT_LIMIT, MAX_LIMIT),
  };
}

function normalized(value: string | number | undefined | null, maxLength = 80): string | undefined {
  const label = String(value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return label ? label.slice(0, maxLength).replace(/-+$/g, "") : undefined;
}

function compactText(value: string | undefined, maxLength = 320): string | undefined {
  const text = value?.replace(/\s+/g, " ").trim();
  if (!text) return undefined;
  return text.length > maxLength ? `${text.slice(0, maxLength - 1).trim()}...` : text;
}

function parseDate(value: string | null | undefined, fallback = "1970-01-01T00:00:00.000Z"): string {
  const text = value?.trim();
  if (!text) return fallback;
  const match = /^([A-Za-z]+)\s+(\d{1,2}),\s+(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?\s*([A-Z]{2,4})?)?$/i.exec(text);
  if (match) {
    const month = MONTHS[match[1]?.toLowerCase() ?? ""];
    if (month !== undefined) {
      const day = Number.parseInt(match[2] ?? "1", 10);
      const year = Number.parseInt(match[3] ?? "1970", 10);
      let hour = Number.parseInt(match[4] ?? "0", 10);
      const minute = Number.parseInt(match[5] ?? "0", 10);
      const second = Number.parseInt(match[6] ?? "0", 10);
      const meridiem = match[7]?.toUpperCase();
      const tz = match[8]?.toUpperCase();
      if (meridiem === "PM" && hour < 12) hour += 12;
      if (meridiem === "AM" && hour === 12) hour = 0;
      const localMillis = Date.UTC(year, month, day, hour, minute, second);
      const offsetMinutes = tz ? TZ_OFFSETS_MINUTES[tz] : 0;
      if (offsetMinutes !== undefined) return new Date(localMillis - offsetMinutes * 60_000).toISOString();
    }
  }
  const normalizedText = text.replace(/(\d)(AM|PM)\s+([A-Z]{2,4})$/i, "$1 $2 $3");
  const millis = Date.parse(normalizedText);
  return Number.isFinite(millis) ? new Date(millis).toISOString() : fallback;
}

function isBoxedWarning(value: boolean | string | undefined): boolean {
  if (typeof value === "boolean") return value;
  const label = normalized(value);
  return label === "true" || label === "yes" || label === "y" || label === "1";
}

function dailyMedSplsUrl(config: Config): URL {
  const url = new URL(config.apiUrl);
  url.searchParams.set("drug_name", config.drugName);
  url.searchParams.set("name_type", config.nameType);
  url.searchParams.set("pagesize", String(config.limit));
  url.searchParams.set("page", String(config.page));
  if (config.boxedWarning !== undefined) url.searchParams.set("boxed_warning", config.boxedWarning);
  return url;
}

function drugInfoUrl(setId: string): string {
  return `https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=${encodeURIComponent(setId)}`;
}

function splFromRaw(raw: RawSpl, response: DailyMedResponse, index: number): DailyMedSpl {
  const setId = raw.setid?.trim() || `missing-setid-${index + 1}`;
  return {
    setId,
    splVersion: raw.spl_version,
    title: raw.title?.trim() || `DailyMed SPL ${setId}`,
    publishedDate: parseDate(raw.published_date),
    documentType: raw.document_type?.trim(),
    marketingCategory: raw.marketing_category?.trim(),
    deaScheduleCode: raw.dea_schedule_code?.trim(),
    boxedWarning: raw.boxed_warning,
    dbPublishedDate: parseDate(response.metadata?.db_published_date),
    sourceUrl: drugInfoUrl(setId),
    raw,
  };
}

function splsFromResponse(response: DailyMedResponse): DailyMedSpl[] {
  return (response.data ?? []).map((raw, index) => splFromRaw(raw, response, index));
}

function encodePayload(spl: DailyMedSpl): string {
  return Buffer.from(JSON.stringify(spl), "utf8").toString("base64url");
}

function decodePayload(payload: string): DailyMedSpl {
  return JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as DailyMedSpl;
}

function splSubjectId(spl: DailyMedSpl): string {
  return `${SUBJECT_KIND}:${encodeURIComponent(spl.setId)}:${encodeURIComponent(String(spl.splVersion ?? 0))}:${encodePayload(spl)}`;
}

function parseSplSubjectId(id: string): DailyMedSpl {
  const raw = id.startsWith(`${SUBJECT_KIND}:`) ? id.slice(`${SUBJECT_KIND}:`.length) : id;
  const parts = raw.split(":");
  if (parts.length < 3) throw new Error(`expected id '${SUBJECT_KIND}:<setid>:<spl-version>:<payload>', got '${id}'`);
  const payload = parts.slice(2).join(":");
  if (!payload) throw new Error(`expected id '${SUBJECT_KIND}:<setid>:<spl-version>:<payload>', got '${id}'`);
  return decodePayload(payload);
}

function titleFromSpl(spl: DailyMedSpl): string {
  return spl.title;
}

function nativeStatus(spl: DailyMedSpl): string {
  if (isBoxedWarning(spl.boxedWarning)) return "boxed-warning";
  return normalized(spl.marketingCategory) ?? normalized(spl.documentType) ?? "published";
}

function statusFromSpl(_spl: DailyMedSpl): SubjectStatus {
  return "done";
}

function priorityFromSpl(spl: DailyMedSpl): number {
  if (isBoxedWarning(spl.boxedWarning)) return 3;
  const dea = normalized(spl.deaScheduleCode);
  return dea && dea !== "none" ? 2 : 1;
}

function labelsFromSpl(spl: DailyMedSpl, config?: Config): string[] {
  const labels = new Set<string>(["dailymed", "spl", `status:${nativeStatus(spl)}`]);
  const drug = normalized(config?.drugName);
  if (drug) labels.add(`drug:${drug}`);
  const document = normalized(spl.documentType);
  if (document) labels.add(`document:${document}`);
  const marketing = normalized(spl.marketingCategory);
  if (marketing) labels.add(`marketing:${marketing}`);
  const dea = normalized(spl.deaScheduleCode);
  if (dea) labels.add(`dea:${dea}`);
  if (isBoxedWarning(spl.boxedWarning)) labels.add("boxed-warning");
  return [...labels];
}

function subjectFromSpl(spl: DailyMedSpl, config?: Config): Subject {
  const description = compactText([spl.documentType, spl.marketingCategory, spl.deaScheduleCode ? `DEA ${spl.deaScheduleCode}` : undefined].filter(Boolean).join(". "));
  return {
    id: splSubjectId(spl),
    kind: SUBJECT_KIND,
    title: titleFromSpl(spl),
    description,
    status: statusFromSpl(spl),
    created_at: spl.publishedDate,
    updated_at: spl.publishedDate,
    labels: labelsFromSpl(spl, config),
    assignee: undefined,
    url: spl.sourceUrl,
    native_status: nativeStatus(spl),
    priority: priorityFromSpl(spl),
    custom: {
      setid: spl.setId,
      spl_version: spl.splVersion,
      title: spl.title,
      published_date: spl.publishedDate,
      document_type: spl.documentType,
      marketing_category: spl.marketingCategory,
      dea_schedule_code: spl.deaScheduleCode,
      boxed_warning: spl.boxedWarning,
      db_published_date: spl.dbPublishedDate,
      source_url: spl.sourceUrl,
      raw: spl.raw,
    },
  };
}

function matchesConfiguredFilters(config: Config, spl: DailyMedSpl): boolean {
  if (config.documentType && normalized(config.documentType) !== normalized(spl.documentType)) return false;
  if (config.marketingCategory && normalized(config.marketingCategory) !== normalized(spl.marketingCategory)) return false;
  if (config.boxedWarning !== undefined && isBoxedWarning(config.boxedWarning) !== isBoxedWarning(spl.boxedWarning)) return false;
  if (config.query) {
    const needle = config.query.toLowerCase();
    const haystack = [spl.setId, spl.splVersion, spl.title, spl.documentType, spl.marketingCategory, spl.deaScheduleCode, spl.boxedWarning].join(" ").toLowerCase();
    if (!haystack.includes(needle)) return false;
  }
  return true;
}

function matchesFilters(config: Config, spl: DailyMedSpl, params: SubjectListParams): boolean {
  if (!matchesConfiguredFilters(config, spl)) return false;
  const subject = subjectFromSpl(spl, config);
  if (params.status && params.status.length > 0 && !params.status.includes(subject.status)) return false;
  if (params.assignee && params.assignee.length > 0 && (!subject.assignee || !params.assignee.includes(subject.assignee))) return false;
  const labels = new Set(subject.labels ?? []);
  if (params.labels_all && !params.labels_all.every((label) => labels.has(label))) return false;
  if (params.labels_any && params.labels_any.length > 0 && !params.labels_any.some((label) => labels.has(label))) return false;
  if (params.updated_since && new Date(subject.updated_at) < new Date(params.updated_since)) return false;
  return true;
}

function sortSpls(spls: DailyMedSpl[]): DailyMedSpl[] {
  return [...spls].sort((left, right) => {
    const byDate = new Date(right.publishedDate).getTime() - new Date(left.publishedDate).getTime();
    return byDate || left.title.localeCompare(right.title) || left.setId.localeCompare(right.setId) || (left.splVersion ?? 0) - (right.splVersion ?? 0);
  });
}

function listWindow<T>(items: T[], params: SubjectListParams, fallbackLimit: number): { items: T[]; nextCursor: string | null } {
  const offset = params.cursor ? Math.max(0, Number.parseInt(params.cursor, 10) || 0) : 0;
  const requestedLimit = params.limit && Number.isFinite(params.limit) && params.limit > 0 ? Math.trunc(params.limit) : fallbackLimit;
  const limit = Math.min(requestedLimit, fallbackLimit);
  const page = items.slice(offset, offset + limit);
  const nextOffset = offset + page.length;
  return { items: page, nextCursor: nextOffset < items.length ? String(nextOffset) : null };
}

class DailyMedSplsClient {
  constructor(private readonly config: Config) {}

  async requestJson(url: URL): Promise<DailyMedResponse> {
    const response = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": `${NAME}/${VERSION} (https://github.com/launchapp-dev/${NAME})`,
      },
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`DailyMed API ${response.status} ${response.statusText}: ${text.slice(0, 500)}`);
    const parsed = JSON.parse(text) as DailyMedResponse;
    if (!Array.isArray(parsed.data)) throw new Error("DailyMed API returned a payload without a data array");
    return parsed;
  }

  async list(): Promise<DailyMedSpl[]> {
    const spls = splsFromResponse(await this.requestJson(dailyMedSplsUrl(this.config)));
    return sortSpls(spls.filter((spl) => matchesConfiguredFilters(this.config, spl)));
  }

  async get(id: string): Promise<DailyMedSpl> {
    return parseSplSubjectId(id);
  }
}

function buildBackend(): SubjectBackend {
  let cached: { client: DailyMedSplsClient; config: Config } | null = null;
  const runtime = (): { client: DailyMedSplsClient; config: Config } => {
    if (!cached) {
      const config = readConfig();
      cached = { client: new DailyMedSplsClient(config), config };
    }
    return cached;
  };
  return {
    async list(params) {
      const { client, config } = runtime();
      const spls = (await client.list()).filter((spl) => matchesFilters(config, spl, params));
      const page = listWindow(spls, params, config.limit);
      return {
        subjects: page.items.map((spl) => subjectFromSpl(spl, config)),
        next_cursor: page.nextCursor,
        fetched_at: new Date().toISOString(),
      };
    },
    async get(params) {
      const { client, config } = runtime();
      return subjectFromSpl(await client.get(params.id), config);
    },
    schema() {
      return {
        kinds: [SUBJECT_KIND],
        status_values: ["ready", "in-progress", "blocked", "done", "cancelled"],
        supports_watch: false,
        supports_create: false,
        supports_pagination: true,
        native_status_values: ["boxed-warning", "otc-monograph-drug", "human-otc-drug-label", "human-prescription-drug-label", "published"],
        status_dispatch_hints: [
          { native_status: "boxed-warning", status: "done" },
          { native_status: "otc-monograph-drug", status: "done" },
          { native_status: "human-otc-drug-label", status: "done" },
          { native_status: "human-prescription-drug-label", status: "done" },
          { native_status: "published", status: "done" },
        ],
        custom_fields: ["setid", "spl_version", "title", "published_date", "document_type", "marketing_category", "dea_schedule_code", "boxed_warning", "db_published_date", "source_url", "raw"],
      };
    },
    async health() {
      try {
        const { client } = runtime();
        await client.list();
        return { status: "healthy", uptime_ms: null, memory_usage_bytes: null, last_error: null };
      } catch (err) {
        return { status: "unhealthy", uptime_ms: null, memory_usage_bytes: null, last_error: String(err) };
      }
    },
  };
}

export {
  DailyMedSplsClient,
  dailyMedSplsUrl,
  drugInfoUrl,
  labelsFromSpl,
  listWindow,
  matchesConfiguredFilters,
  matchesFilters,
  nativeStatus,
  parseDate,
  parseSplSubjectId,
  priorityFromSpl,
  sortSpls,
  splFromRaw,
  splSubjectId,
  splsFromResponse,
  statusFromSpl,
  subjectFromSpl,
  titleFromSpl,
};

const plugin = definePlugin({
  kind: PluginKind.SubjectBackend,
  name: NAME,
  version: VERSION,
  description: "DailyMed Structured Product Labels subject backend plugin for Animus",
  subject_kinds: [SUBJECT_KIND],
  env_required: [
    { name: "DAILYMED_SPLS_API_URL", description: `Optional DailyMed SPLs API URL. Defaults to ${DEFAULT_API_URL}.`, required: false },
    { name: "DAILYMED_SPLS_DRUG_NAME", description: `DailyMed drug_name query. Defaults to ${DEFAULT_DRUG_NAME}.`, required: false },
    { name: "DAILYMED_SPLS_NAME_TYPE", description: `DailyMed name_type query. Defaults to ${DEFAULT_NAME_TYPE}.`, required: false },
    { name: "DAILYMED_SPLS_QUERY", description: "Optional local text query over SPL title, set id, category, DEA schedule, and boxed warning fields.", required: false },
    { name: "DAILYMED_SPLS_DOCUMENT_TYPE", description: "Optional local document type filter.", required: false },
    { name: "DAILYMED_SPLS_MARKETING_CATEGORY", description: "Optional local marketing category filter.", required: false },
    { name: "DAILYMED_SPLS_BOXED_WARNING", description: "Optional boxed warning filter. Accepts true or false.", required: false },
    { name: "DAILYMED_SPLS_PAGE", description: `DailyMed API page number. Defaults to ${DEFAULT_PAGE}.`, required: false },
    { name: "DAILYMED_SPLS_LIMIT", description: `Optional list page size from 1 to ${MAX_LIMIT}. Defaults to ${DEFAULT_LIMIT}.`, required: false },
  ],
  impl: buildBackend(),
});

function isDirectRun(): boolean {
  const entry = process.argv[1] ?? "";
  return entry.endsWith("index.cjs") || entry.endsWith("index.js") || entry.endsWith(NAME);
}

if (isDirectRun()) {
  plugin.run().catch((err) => {
    process.stderr.write(`[${NAME}] fatal: ${String(err)}\n`);
    process.exit(1);
  });
}
