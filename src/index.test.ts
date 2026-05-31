import { describe, expect, it } from "vitest";
import {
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
} from "./index";

const config = {
  apiUrl: "https://dailymed.nlm.nih.gov/dailymed/services/v2/spls.json",
  drugName: "aspirin",
  nameType: "both",
  page: 1,
  limit: 3,
};

const raw = {
  setid: "80e58390-69fb-48f7-ad3a-a13f125cd921",
  title: "MIGRAINE RELIEF (ACETAMINOPHEN, ASPIRIN, CAFFEINE) TABLET, FILM COATED [RITE AID CORPORATION]",
  published_date: "May 28, 2026",
  spl_version: 11,
  document_type: "HUMAN OTC DRUG LABEL",
  marketing_category: "OTC MONOGRAPH DRUG",
  dea_schedule_code: "none",
  boxed_warning: false,
};

const response = {
  metadata: {
    db_published_date: "May 29, 2026 07:40:57PM EST",
    elements_per_page: 3,
    current_url: "https://dailymed.nlm.nih.gov/dailymed/services/v2/spls.json?drug_name=aspirin&name_type=both&pagesize=3&page=1",
    total_elements: 1076,
    total_pages: 359,
    current_page: 1,
    next_page: 2,
  },
  data: [raw],
};

const spl = {
  setId: "80e58390-69fb-48f7-ad3a-a13f125cd921",
  splVersion: 11,
  title: "MIGRAINE RELIEF (ACETAMINOPHEN, ASPIRIN, CAFFEINE) TABLET, FILM COATED [RITE AID CORPORATION]",
  publishedDate: "2026-05-28T00:00:00.000Z",
  documentType: "HUMAN OTC DRUG LABEL",
  marketingCategory: "OTC MONOGRAPH DRUG",
  deaScheduleCode: "none",
  boxedWarning: false,
  dbPublishedDate: "2026-05-30T00:40:57.000Z",
  sourceUrl: "https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=80e58390-69fb-48f7-ad3a-a13f125cd921",
  raw,
};

describe("DailyMed SPL helpers", () => {
  it("parses DailyMed dates, URLs, ids, and payloads", () => {
    expect(parseDate("May 28, 2026")).toBe("2026-05-28T00:00:00.000Z");
    expect(parseDate("May 29, 2026 07:40:57PM EST")).toBe("2026-05-30T00:40:57.000Z");
    expect(parseDate("bad", "2026-01-01T00:00:00.000Z")).toBe("2026-01-01T00:00:00.000Z");
    const url = dailyMedSplsUrl(config);
    expect(url.toString()).toBe("https://dailymed.nlm.nih.gov/dailymed/services/v2/spls.json?drug_name=aspirin&name_type=both&pagesize=3&page=1");
    expect(drugInfoUrl(spl.setId)).toBe(spl.sourceUrl);
    const id = splSubjectId(spl);
    expect(id.startsWith("dailymed.spl:80e58390-69fb-48f7-ad3a-a13f125cd921:11:")).toBe(true);
    expect(parseSplSubjectId(id)).toEqual(spl);
  });

  it("maps raw DailyMed SPL records", () => {
    expect(splFromRaw(raw, response, 0)).toEqual(spl);
    expect(splsFromResponse(response)).toEqual([spl]);
  });

  it("maps status, priority, labels, titles, and subjects", () => {
    expect(titleFromSpl(spl)).toBe(raw.title);
    expect(nativeStatus(spl)).toBe("otc-monograph-drug");
    expect(statusFromSpl(spl)).toBe("done");
    expect(priorityFromSpl(spl)).toBe(1);
    expect(priorityFromSpl({ ...spl, boxedWarning: true })).toBe(3);
    expect(priorityFromSpl({ ...spl, deaScheduleCode: "C48675" })).toBe(2);
    expect(labelsFromSpl(spl, config)).toEqual(["dailymed", "spl", "status:otc-monograph-drug", "drug:aspirin", "document:human-otc-drug-label", "marketing:otc-monograph-drug", "dea:none"]);
    const subject = subjectFromSpl(spl, config);
    expect(subject.id).toBe(splSubjectId(spl));
    expect(subject.kind).toBe("dailymed.spl");
    expect(subject.title).toBe(raw.title);
    expect(subject.status).toBe("done");
    expect(subject.native_status).toBe("otc-monograph-drug");
    expect(subject.url).toBe(spl.sourceUrl);
    expect(subject.custom?.setid).toBe(spl.setId);
    expect(subject.custom?.spl_version).toBe(11);
    expect(subject.custom?.published_date).toBe("2026-05-28T00:00:00.000Z");
  });

  it("filters configured SPLs and Animus subject filters", () => {
    expect(matchesConfiguredFilters({ ...config, query: "migraine relief" }, spl)).toBe(true);
    expect(matchesConfiguredFilters({ ...config, query: "missing" }, spl)).toBe(false);
    expect(matchesConfiguredFilters({ ...config, documentType: "human otc drug label" }, spl)).toBe(true);
    expect(matchesConfiguredFilters({ ...config, documentType: "human prescription drug label" }, spl)).toBe(false);
    expect(matchesConfiguredFilters({ ...config, marketingCategory: "OTC MONOGRAPH DRUG" }, spl)).toBe(true);
    expect(matchesConfiguredFilters({ ...config, boxedWarning: "false" }, spl)).toBe(true);
    expect(matchesConfiguredFilters({ ...config, boxedWarning: "true" }, spl)).toBe(false);
    expect(matchesFilters(config, spl, { labels_all: ["dailymed", "drug:aspirin"] })).toBe(true);
    expect(matchesFilters(config, spl, { labels_any: ["boxed-warning", "marketing:otc-monograph-drug"] })).toBe(true);
    expect(matchesFilters(config, spl, { updated_since: "2027-01-01T00:00:00.000Z" })).toBe(false);
  });

  it("sorts and windows SPLs", () => {
    const older = { ...spl, title: "Older", setId: "older", publishedDate: "2026-05-01T00:00:00.000Z" };
    const sameDayEarlierTitle = { ...spl, title: "Aspirin", setId: "aspirin" };
    expect(sortSpls([older, spl, sameDayEarlierTitle]).map((item) => item.title)).toEqual(["Aspirin", spl.title, "Older"]);
    expect(listWindow([1, 2, 3, 4], { cursor: "1", limit: 2 }, 50)).toEqual({ items: [2, 3], nextCursor: "3" });
  });
});
