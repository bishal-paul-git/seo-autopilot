// The job list agreed in topic 1 (D78). One entry per row of docs/product/PLAN-TOPICS.md. A job type is the only
// way work enters the new system: the planner picks only Auto and Auto + notice rows, and the gates accept only the
// fields a row lists. "never" and "later" rows have no fields, so no result for them can pass a gate (rule 1 of
// topic 3: never rows have no code path, they are not just switched off).

export const TREATMENTS = ["auto", "auto-notice", "later", "never"];

/** Length limits per field, in characters (inclusive). Shared so the brief and the gate quote the same numbers. */
export const FIELD_LIMITS = {
  title: [10, 65],
  meta_description: [50, 160],
  img_alt: [3, 125],
  h1: [3, 90],
  answer_block: [40, 600],
};

export const JOBS = [
  { id: "titles-meta", row: 1, name: "Titles and meta descriptions", treatment: "auto", fields: ["title", "meta_description"],
    playbook: "knowledge/titles-descriptions-and-ctr.md", siteChange: true },
  { id: "technical-fixes", row: 2, name: "Technical fixes", treatment: "auto", fields: ["img_alt", "internal_link", "canonical", "h1"],
    playbook: "knowledge/technical-seo-checklist.md", siteChange: true },
  { id: "structured-data", row: 3, name: "Structured data", treatment: "auto", fields: ["jsonld"],
    playbook: "knowledge/structured-data.md", siteChange: true },
  { id: "internal-links", row: 4, name: "Internal links", treatment: "auto", fields: ["internal_link_add"],
    playbook: "knowledge/topical-authority-and-internal-linking.md", siteChange: true },
  { id: "indexing", row: 5, name: "Indexing submissions", treatment: "auto", fields: ["index_submit"],
    playbook: "knowledge/indexing-and-crawl-diagnosis.md", siteChange: false },
  // Speed: fixes on one page are Auto + notice; anything that touches templates or hosting is report only (D78).
  { id: "speed", row: 6, name: "Speed", treatment: "auto-notice", fields: ["image_loading", "image_dimensions", "preload"],
    playbook: "knowledge/technical-seo-checklist.md", siteChange: true, reportOnlyWhen: ["template", "hosting"] },
  { id: "article-refresh", row: 7, name: "Refresh existing articles", treatment: "auto-notice", fields: ["body_section"],
    playbook: "knowledge/refreshing-and-pruning-content.md", siteChange: true },
  { id: "new-articles", row: 8, name: "New articles", treatment: "later", fields: [], playbook: "knowledge/content-briefs-and-drafting.md" },
  { id: "ai-readiness", row: 9, name: "AI-search readiness", treatment: "auto", fields: ["answer_block", "llms_txt"],
    playbook: "knowledge/ai-search-visibility.md", siteChange: true },
  { id: "local-listings", row: 10, name: "Local listings", treatment: "later", fields: [], playbook: "knowledge/local-seo.md" },
  { id: "outreach", row: 11, name: "Backlinks and outreach", treatment: "never", fields: [] },
  { id: "destructive", row: 12, name: "Deleting pages, site-wide noindex, section redirects, domain or hosting changes", treatment: "never", fields: [] },
  { id: "sensitive-text", row: 13, name: "Pricing, legal, medical, financial or testimonial text", treatment: "never", fields: [] },
];

const BY_ID = new Map(JOBS.map((j) => [j.id, j]));
export const jobType = (id) => BY_ID.get(id) || null;
/** Job types the planner may pick: the Auto and Auto + notice rows. */
export const runnable = () => JOBS.filter((j) => j.treatment === "auto" || j.treatment === "auto-notice");
export const isRunnable = (id) => { const j = jobType(id); return !!j && (j.treatment === "auto" || j.treatment === "auto-notice"); };
export const needsNotice = (id) => jobType(id)?.treatment === "auto-notice";
