import { parseTypeScriptFile } from "../analysis/parsers/tsParser";
import { parsePythonFile } from "../analysis/parsers/pythonParser";
import { parseJavaFile } from "../analysis/parsers/javaParser";
import { languageForPath, type SourceSnapshot } from "./snapshots";

export const VERIFIER_VERSION = "2.0.0";
export const RULE_SET_VERSION = "2.0.0";

export type CheckStatus = "passed" | "failed" | "needs_review" | "not_run" | "blocked" | "skipped" | "unsupported";
export interface VerificationCheck { id: string; label: string; status: CheckStatus; detail: string; category: string; origin: string; }
export interface VerificationFindingInput {
  ruleKey: string; origin: string; category: string; severity: string;
  confidence: string; status: string; title: string; explanation: string;
  filePath?: string; symbolName?: string; startLine?: number; endLine?: number;
  sourceSha?: string; snapshotHash?: string;
  evidence: string[]; recommendation?: string; relatedMemoryIds?: string[];
}
export interface VerificationMetrics {
  sourceCoveragePercent: number; eligibleFiles: number; retrievedSnapshots: number;
  requiredSnapshots: number; unsupportedFiles: number; symbolCoveragePercent: number;
  changedSymbols: number; parsedSymbols: number; ruleCoveragePercent: number;
  testsDiscovered: number; testsExecuted: number; testsPassed: number; testsFailed: number;
  ciChecks: number; ciPassed: number; ciFailed: number; ciPending: number;
  memoriesEvaluated: number; aiReviewStatus: string;
  scoreFactors: Array<{ factor: string; points: number }>;
}
export interface CiEvidenceInput { name: string; status: string; conclusion: string | null; commitSha: string; }
type MemoryContext = Array<{ id: string; category: string; title: string; description: string; confidence: string; status: string; stale: boolean; filePathsJson: string }>;

interface Rule { key: string; category: string; severity: string; confidence: string; languages: string[]; regex: RegExp; title: string; detail: string; recommendation: string; }
const RULES: Rule[] = [
  { key: "security.eval", category: "security", severity: "high", confidence: "medium", languages: ["typescript", "javascript"], regex: /\beval\s*\(/, title: "Dynamic code evaluation detected", detail: "Changed source contains eval(). Review the input source and trust boundary; this alone is not proof of exploitability.", recommendation: "Avoid eval; use explicit parsing or constrained interpretation." },
  { key: "security.function-constructor", category: "security", severity: "high", confidence: "medium", languages: ["typescript", "javascript"], regex: /\bnew\s+Function\s*\(/, title: "Dynamic Function constructor detected", detail: "Changed source constructs executable code dynamically. Review its input boundary.", recommendation: "Replace dynamic code generation with explicit control flow." },
  { key: "security.raw-html", category: "security", severity: "medium", confidence: "medium", languages: ["typescript", "javascript"], regex: /dangerouslySetInnerHTML\s*=\s*\{/, title: "Raw HTML injection sink detected", detail: "Changed source uses dangerouslySetInnerHTML. Verify supplied HTML is trusted or sanitized.", recommendation: "Sanitize untrusted HTML or avoid raw HTML injection." },
  { key: "security.process-exec", category: "security", severity: "medium", confidence: "low", languages: ["typescript", "javascript"], regex: /\b(child_process|execSync|spawnSync)\b/, title: "Process execution API referenced", detail: "Changed source references process execution. Review argument construction and trust boundaries.", recommendation: "Use argument arrays and strict allowlists; avoid shell interpolation." },
  { key: "security.hardcoded-secret", category: "security", severity: "high", confidence: "medium", languages: ["typescript", "javascript", "python", "java"], regex: /\b(api[_-]?key|secret|password|passwd|token)\s*[:=]\s*["'][^"'\s]{12,}["']/i, title: "Possible hardcoded credential", detail: "A credential-like literal appears in changed source. Value is not shown here. Confirm it is not a real secret.", recommendation: "Move secrets to environment/secret storage and rotate if real." },
  { key: "security.sql-string", category: "security", severity: "medium", confidence: "low", languages: ["typescript", "javascript", "python", "java"], regex: /\b(SELECT|INSERT INTO|UPDATE|DELETE FROM)\b[^;\n]*(\+|\$\{|%s|\.format\()/i, title: "Possible SQL string construction", detail: "SQL appears to be built by string interpolation. Confirm parameterization; pattern alone is not proof of injection.", recommendation: "Use parameterized queries / ORM bindings." },
  { key: "python.eval-exec", category: "security", severity: "high", confidence: "medium", languages: ["python"], regex: /\b(eval|exec)\s*\(/, title: "Python dynamic evaluation detected", detail: "Changed Python source uses eval/exec. Review input trust boundary.", recommendation: "Replace with explicit parsing (e.g. ast.literal_eval where suitable)." },
  { key: "python.pickle", category: "security", severity: "medium", confidence: "medium", languages: ["python"], regex: /\bpickle\.(loads?|Unpickler)\b/, title: "Unsafe deserialization (pickle)", detail: "Pickle loading of untrusted data can execute code. Confirm data source is trusted.", recommendation: "Use a safe format (JSON) for untrusted data." },
  { key: "python.shell-true", category: "security", severity: "medium", confidence: "medium", languages: ["python"], regex: /shell\s*=\s*True/, title: "subprocess shell=True", detail: "Shell execution with constructed commands risks injection. Review argument sources.", recommendation: "Pass argument lists with shell=False." },
  { key: "java.runtime-exec", category: "security", severity: "medium", confidence: "low", languages: ["java"], regex: /Runtime\.getRuntime\(\)\.exec\s*\(|new\s+ProcessBuilder\s*\(/, title: "Process execution in Java", detail: "Changed Java source starts processes. Review argument construction.", recommendation: "Use fixed argument arrays and allowlists." },
  { key: "java.deserialization", category: "security", severity: "medium", confidence: "medium", languages: ["java"], regex: /ObjectInputStream|readObject\s*\(/, title: "Java native deserialization", detail: "Native deserialization of untrusted data is risky. Confirm source trust.", recommendation: "Prefer safe data formats with explicit schemas." },
  { key: "maintainability.todo", category: "maintainability", severity: "info", confidence: "low", languages: ["typescript", "javascript", "python", "java"], regex: /\b(TODO|FIXME)\b/, title: "Unresolved implementation marker", detail: "Changed source contains TODO/FIXME; confirm work is intentionally deferred.", recommendation: "Resolve the marker or document why it remains." },
];

function parseSymbols(path: string, content: string): { names: string[]; exported: string[]; ok: boolean } {
  const language = languageForPath(path);
  try {
    const result = language === "python" ? parsePythonFile(path, content)
      : language === "java" ? parseJavaFile(path, content)
      : parseTypeScriptFile(path, content);
    return { names: result.symbols.map((s) => s.name), exported: result.exports, ok: result.analysisStatus !== "error" };
  } catch { return { names: [], exported: [], ok: false }; }
}

export interface VerifyInput {
  snapshots: SourceSnapshot[];
  changedFiles: Array<{ path: string; status: string; previousPath?: string | null }>;
  tests: unknown[]; memories: MemoryContext;
  baseSha: string; mergeBaseSha: string; headSha: string;
  ciChecks?: CiEvidenceInput[]; ciStatus?: "available" | "unavailable" | "not_configured";
  aiStatus?: string;
}

export function verifyChange(input: VerifyInput) {
  const findings: VerificationFindingInput[] = [];
  const eligible = input.changedFiles.filter((f) => languageForPath(f.path));
  const unsupported = input.changedFiles.length - eligible.length;
  const required = input.snapshots.filter((s) => s.status !== "not_applicable");
  const retrieved = required.filter((s) => s.status === "retrieved" && typeof s.content === "string");
  const missing = required.filter((s) => s.status !== "retrieved");
  const headSnapshots = retrieved.filter((s) => s.kind === "head");
  const sourceCoverage = required.length === 0 ? 100 : Math.round((retrieved.length / required.length) * 100);

  let changedSymbols = 0; let parsedSymbols = 0;
  for (const file of eligible) {
    const base = input.snapshots.find((s) => s.kind === "base" && s.path === (file.previousPath ?? file.path));
    const head = input.snapshots.find((s) => s.kind === "head" && s.path === file.path);
    const baseParsed = base?.content != null ? parseSymbols(file.path, base.content) : null;
    const headParsed = head?.content != null ? parseSymbols(file.path, head.content) : null;
    const baseNames = new Set(baseParsed?.names ?? []);
    const headNames = new Set(headParsed?.names ?? []);
    const added = [...headNames].filter((n) => !baseNames.has(n));
    const removed = [...baseNames].filter((n) => !headNames.has(n));
    changedSymbols += added.length + removed.length;
    if (baseParsed?.ok || headParsed?.ok) parsedSymbols += added.length + removed.length;
    const removedExports = (baseParsed?.exported ?? []).filter(
      (name) => headParsed && !headParsed.exported.includes(name) && file.status !== "removed");
    for (const name of removedExports.slice(0, 10)) {
      findings.push({
        ruleKey: "api.removed-export", origin: "parser", category: "api_compatibility",
        severity: "high", confidence: "high", status: "needs_review",
        title: `Exported symbol removed: ${name}`,
        explanation: `${name} was exported at the merge-base but is not exported at head. Callers may break.`,
        filePath: file.path, symbolName: name, sourceSha: input.headSha,
        snapshotHash: head?.contentHash ?? undefined,
        evidence: [`Base exports included ${name}; head exports do not (parser evidence).`],
        recommendation: "Restore the export, provide a migration, or confirm no callers remain.",
      });
    }
  }
  const symbolCoverage = changedSymbols === 0 ? (retrieved.length ? 100 : 0) : Math.round((parsedSymbols / changedSymbols) * 100);

  let rulesEvaluated = 0;
  const applicableRules = new Set<string>();
  for (const snapshot of headSnapshots) {
    const content = snapshot.content ?? "";
    for (const rule of RULES) {
      if (!rule.languages.includes(snapshot.language ?? "")) continue;
      applicableRules.add(rule.key); rulesEvaluated += 1;
      const match = rule.regex.exec(content);
      if (!match) continue;
      const line = content.slice(0, match.index).split("\n").length;
      findings.push({
        ruleKey: rule.key, origin: "deterministic", category: rule.category,
        severity: rule.severity, confidence: rule.confidence, status: "needs_review",
        title: rule.title, explanation: rule.detail,
        filePath: snapshot.path, startLine: line, endLine: line,
        sourceSha: input.headSha, snapshotHash: snapshot.contentHash ?? undefined,
        evidence: [`Pattern matched at ${snapshot.path}:${line} in snapshot ${snapshot.contentHash?.slice(0, 12) ?? "unknown"}.`, "Static heuristic only; not proof of exploitability."],
        recommendation: rule.recommendation,
      });
    }
  }
  const ruleCoverage = headSnapshots.length === 0 ? 0 : 100;

  if (!input.tests.length && eligible.length) {
    findings.push({
      ruleKey: "testing.no-associated-tests", origin: "deterministic", category: "testing",
      severity: "medium", confidence: "medium", status: "needs_review",
      title: "No affected tests identified",
      explanation: "The indexed dependency graph did not associate tests with this change. The graph may be incomplete; this does not prove tests do not exist.",
      evidence: ["No test association returned by PR Impact analysis."],
      recommendation: "Add or identify regression tests and verify them in CI.",
    });
  }

  let memoriesEvaluated = 0;
  for (const memory of input.memories) {
    if (memory.stale || memory.status !== "accepted") continue;
    memoriesEvaluated += 1;
    let paths: string[] = [];
    try { paths = JSON.parse(memory.filePathsJson) as string[]; } catch { paths = []; }
    const matched = paths.filter((path) => input.changedFiles.some((f) => f.path === path));
    if (matched.length) {
      findings.push({
        ruleKey: "memory.applicable-constraint", origin: "memory", category: "architecture",
        severity: "medium", confidence: "low", status: "needs_review",
        title: `Review applicable engineering memory: ${memory.title}`,
        explanation: `An accepted repository memory is associated with changed paths: ${matched.join(", ")}. This is a review reminder, not an asserted violation.`,
        filePath: matched[0],
        evidence: [`Engineering memory ${memory.id}: ${memory.description}`],
        recommendation: "Compare the change against this decision and confirm whether it still applies.",
        relatedMemoryIds: [memory.id],
      });
    }
  }

  const ci = (input.ciChecks ?? []).filter((c) => c.commitSha === input.headSha);
  const ciPassed = ci.filter((c) => c.conclusion === "success").length;
  const ciFailed = ci.filter((c) => ["failure", "timed_out", "cancelled", "action_required"].includes(c.conclusion ?? "")).length;
  const ciPending = ci.filter((c) => c.status !== "completed").length;

  const checks: VerificationCheck[] = [
    { id: "snapshots", label: "Exact-revision source snapshots", category: "evidence", origin: "deterministic",
      status: required.length === 0 ? "skipped" : missing.length ? "needs_review" : "passed",
      detail: required.length === 0 ? "No supported source files in this PR."
        : `${retrieved.length}/${required.length} required snapshots retrieved at merge-base ${input.mergeBaseSha.slice(0, 12)} / head ${input.headSha.slice(0, 12)}.` +
          (missing.length ? ` Missing: ${missing.slice(0, 5).map((s) => `${s.path} (${s.status})`).join(", ")}.` : "") },
    { id: "static-review", label: "Deterministic source rules", category: "security", origin: "deterministic",
      status: headSnapshots.length === 0 ? "not_run" : findings.some((f) => f.origin === "deterministic" && ["critical", "high"].includes(f.severity)) ? "needs_review" : "passed",
      detail: headSnapshots.length === 0
        ? "Not run: no head source snapshot was available. A review on empty source is never reported as passed."
        : `${rulesEvaluated} rule evaluations across ${headSnapshots.length} retrieved head snapshot(s); ${applicableRules.size} distinct rules applicable.` },
    { id: "symbol-diff", label: "Symbol / API surface comparison", category: "api_compatibility", origin: "parser",
      status: retrieved.length === 0 ? "not_run" : "passed",
      detail: retrieved.length === 0 ? "Not run: no snapshots to parse." : `${changedSymbols} added/removed symbol(s) detected by existing TS/Python/Java parsers.` },
    { id: "test-association", label: "Affected test discovery", category: "testing", origin: "deterministic",
      status: input.tests.length ? "passed" : "needs_review",
      detail: `${input.tests.length} affected test association(s) found in the indexed graph. Discovery is not execution.` },
    { id: "test-execution", label: "CI test execution evidence", category: "testing", origin: "ci",
      status: ciFailed > 0 ? "failed" : ciPending > 0 ? "blocked" : ciPassed > 0 ? "passed" : "not_run",
      detail: ci.length
        ? `${ciPassed} check(s) succeeded, ${ciFailed} failed, ${ciPending} pending at head ${input.headSha.slice(0, 12)}.`
        : input.ciStatus === "unavailable"
          ? "CI evidence could not be retrieved from GitHub for this head SHA. Tests are not claimed as executed."
          : "No GitHub check runs found for this head SHA. Untrusted repository scripts are never executed by RepoLens itself." },
    { id: "memory-context", label: "Engineering memory constraints", category: "architecture", origin: "memory",
      status: "passed",
      detail: `${memoriesEvaluated} accepted, current memor${memoriesEvaluated === 1 ? "y" : "ies"} evaluated against changed paths. Absence of memory is not a failure.` },
    { id: "ai-review", label: "AI evidence-constrained review", category: "ai", origin: "ai",
      status: input.aiStatus === "completed" ? "passed" : input.aiStatus === "failed" ? "needs_review" : "skipped",
      detail: input.aiStatus === "completed"
        ? "AI review completed with citations validated against retrieved snapshots."
        : input.aiStatus === "failed"
          ? "AI provider was configured but did not return a usable validated review; deterministic results stand alone."
          : "AI review unavailable: no provider configured (set GEMINI_API_KEY / OPENAI_API_KEY / ANTHROPIC_API_KEY). Deterministic verification still ran; no AI result was fabricated." },
  ];

  const scoreFactors: Array<{ factor: string; points: number }> = [];
  let score = 100;
  const penalize = (factor: string, points: number) => { if (points) { score -= points; scoreFactors.push({ factor, points: -points }); } };
  penalize("Missing source snapshots", missing.length * 10);
  penalize("High/critical findings", findings.filter((f) => ["critical", "high"].includes(f.severity)).length * 12);
  penalize("Medium findings", findings.filter((f) => f.severity === "medium").length * 5);
  penalize("CI failures", ciFailed * 20);
  penalize("No CI execution evidence", ci.length === 0 ? 10 : 0);
  penalize("No associated tests", input.tests.length === 0 && eligible.length ? 8 : 0);
  score = Math.max(0, Math.min(100, score));

  const insufficient = missing.length > 0 || (headSnapshots.length === 0 && eligible.length > 0);
  const readiness = insufficient ? "insufficient_evidence"
    : ciFailed > 0 || findings.some((f) => f.severity === "critical") ? "verification_failed"
    : findings.some((f) => ["high", "medium"].includes(f.severity)) ? "changes_require_attention"
    : ci.length === 0 ? "ready_with_warnings" : "ready_for_review";

  const metrics: VerificationMetrics = {
    sourceCoveragePercent: sourceCoverage, eligibleFiles: eligible.length,
    retrievedSnapshots: retrieved.length, requiredSnapshots: required.length,
    unsupportedFiles: unsupported, symbolCoveragePercent: symbolCoverage,
    changedSymbols, parsedSymbols, ruleCoveragePercent: ruleCoverage,
    testsDiscovered: input.tests.length,
    testsExecuted: ciPassed + ciFailed, testsPassed: ciPassed, testsFailed: ciFailed,
    ciChecks: ci.length, ciPassed, ciFailed, ciPending,
    memoriesEvaluated, aiReviewStatus: input.aiStatus ?? "unavailable", scoreFactors,
  };

  return {
    score, coverage: sourceCoverage, readiness,
    status: insufficient ? "incomplete" : "completed",
    summary: insufficient
      ? "Verification is incomplete: exact-revision source evidence is missing for some files. Do not treat this as a passed review."
      : readiness === "verification_failed"
        ? "Verification found failing CI evidence or critical findings."
        : findings.length
          ? "Verification completed with findings that require review. Score is a documented heuristic, not a merge-safety probability."
          : "Available verification checks passed on retrieved exact-revision source.",
    checks, findings, metrics,
    baseSha: input.baseSha, mergeBaseSha: input.mergeBaseSha, headSha: input.headSha,
    verifierVersion: VERIFIER_VERSION, ruleSetVersion: RULE_SET_VERSION,
  };
}
