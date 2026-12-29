// Codebase Health engine — pure, deterministic, evidence-backed.
// Reuses the existing project index (files/symbols/dependency graph); it does
// not re-clone or execute repository code. Missing data is reported as a
// measurement state, never as zero.
export interface HealthFile {
  path: string; language: string; lineCount: number; size: number;
  category: string; analysisStatus: string; content?: string; isSensitive?: boolean;
  importsJson?: string;
}
export interface HealthSymbol { name: string; kind: string; filePath: string; startLine: number; endLine: number; exported: boolean }
export interface HealthEdge { sourcePath: string; targetPath: string | null; targetExternal: string | null; kind: string; confidence: string }
export interface HealthInput {
  files: HealthFile[]; symbols: HealthSymbol[]; edges: HealthEdge[];
  docIssues?: unknown[]; ci?: { total: number; passed: number; failed: number } | null;
  revisionSha?: string | null;
  coverage?: { lineCoverage: number | null; branchCoverage: number | null; format: string } | null;
  truncated?: { files: number; symbols: number; dependencies: number } | null;
  config?: RepolensConfig | null;
}
export interface Finding {
  findingKey: string; category: string; severity: "critical"|"high"|"medium"|"low"|"info";
  confidence: string; title: string; description: string; impact: string;
  filePath: string | null; symbolName: string | null; startLine: number | null; endLine: number | null;
  evidence: string[]; ruleId: string; remediation: string; effortEstimate: string;
}
export interface Metric { dimension: string; name: string; value: number | null; unit: string; state: string; method: string; source: string; confidence: string }
export interface DepRecord {
  ecosystem: string; packageName: string; declaredVersion: string | null; resolvedVersion: string | null;
  direct: boolean; manifestPath: string; license: string | null;
  advisoryStatus: string; vulnerabilityIds: string[]; advisories: unknown[]; fixedVersion: string | null;
}
export const DIMENSIONS = ["maintainability","reliability","security","dependency","testing","architecture","documentation","complexity","technical_debt","evolution"] as const;

const CODE_EXT = /\.(ts|tsx|js|jsx|mts|cts|mjs|cjs|py|java|go|rb|php|cs|cpp|c|rs)$/i;
const TEST_RE = /(^|\/)(tests?|__tests__|spec)(\/|$)|\.(test|spec)\.[a-z]+$|Test\.java$|_test\.py$/i;

export function stripCommentsAndStrings(content: string): string {
  return content
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\/\/[^\n]*/g, " ")
    .replace(/#[^\n]*/g, " ")
    .replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`/g, '""');
}
export function cyclomaticApprox(content: string): number {
  // Documented approximation: 1 + branch keywords/operators, comments and
  // string literals stripped first. Not a full CFG.
  const m = stripCommentsAndStrings(content).match(/\b(if|else if|for|while|case|catch)\b|&&|\|\||\?[^:.]/g);
  return 1 + (m ? m.length : 0);
}
export function nestingDepth(content: string): number {
  let depth = 0, max = 0;
  for (const ch of content) { if (ch === "{") { depth++; max = Math.max(max, depth); } else if (ch === "}") depth = Math.max(0, depth - 1); }
  return max;
}
function lineOf(content: string, index: number): number { return content.slice(0, index).split("\n").length; }
function maskSecret(s: string): string { return s.length <= 4 ? "****" : `${s.slice(0, 2)}****${s.slice(-2)}`; }

const SECURITY_RULES: { id: string; re: RegExp; severity: Finding["severity"]; title: string; cwe: string; fix: string }[] = [
  { id: "hardcoded-secret", re: /(api[_-]?key|secret|password|token)\s*[:=]\s*["'][A-Za-z0-9_\-./+]{12,}["']/i, severity: "high", title: "Possible hardcoded credential", cwe: "CWE-798", fix: "Move the value to a secret manager / environment variable and rotate it." },
  { id: "private-key", re: /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/, severity: "critical", title: "Private key material in source", cwe: "CWE-321", fix: "Remove and rotate the key immediately; store keys outside the repository." },
  { id: "eval", re: /\beval\s*\(|new Function\s*\(/, severity: "high", title: "Dynamic code evaluation", cwe: "CWE-95", fix: "Replace eval/Function with a safe parser or explicit dispatch." },
  { id: "unsafe-html", re: /dangerouslySetInnerHTML|\.innerHTML\s*=/, severity: "medium", title: "Unsafe HTML insertion (review data flow)", cwe: "CWE-79", fix: "Sanitize untrusted HTML or render as text." },
  { id: "sql-concat", re: /(SELECT|INSERT|UPDATE|DELETE)\b[^"'\n]*["']\s*\+|\+\s*["'][^"'\n]*(WHERE|VALUES)/i, severity: "high", title: "Possible SQL injection via string concatenation", cwe: "CWE-89", fix: "Use parameterised queries." },
  { id: "shell-exec", re: /exec\s*\(\s*`[^`]*\$\{|shell\s*=\s*True|Runtime\.getRuntime\(\)\.exec/, severity: "high", title: "Possible command injection", cwe: "CWE-78", fix: "Pass arguments as an array; never interpolate input into a shell string." },
  { id: "unsafe-deserialize", re: /pickle\.loads|yaml\.load\s*\((?!.*Loader)|ObjectInputStream|unserialize\s*\(/, severity: "high", title: "Unsafe deserialization", cwe: "CWE-502", fix: "Use a safe loader/format and validate the payload shape." },
  { id: "path-traversal", re: /(readFile|createReadStream|open)\s*\([^)]*(req\.|request\.|params|query)/, severity: "medium", title: "Possible path traversal from request input", cwe: "CWE-22", fix: "Resolve against an allow-listed base directory and reject escapes." },
];
const RELIABILITY_RULES: { id: string; re: RegExp; severity: Finding["severity"]; title: string; fix: string }[] = [
  { id: "empty-catch", re: /catch\s*(\([^)]*\))?\s*\{\s*\}/, severity: "medium", title: "Empty catch block swallows errors", fix: "Handle, log with context, or rethrow." },
  { id: "floating-promise", re: /^\s*[A-Za-z_$][\w$.]*\([^)]*\)\.then\(/m, severity: "low", title: "Promise chain without visible catch (review)", fix: "Await with try/catch or attach a rejection handler." },
  { id: "todo-fixme", re: /\b(TODO|FIXME|HACK|XXX)\b/, severity: "info", title: "TODO/FIXME marker", fix: "Track it as an issue or resolve it." },
];

export function parseManifests(files: HealthFile[]): DepRecord[] {
  const deps: DepRecord[] = [];
  const push = (d: Partial<DepRecord> & { ecosystem: string; packageName: string; manifestPath: string }) =>
    deps.push({ declaredVersion: null, resolvedVersion: null, direct: true, license: null, advisoryStatus: "not_checked", vulnerabilityIds: [], advisories: [], fixedVersion: null, ...d });
  for (const f of files) {
    const base = f.path.split("/").pop() ?? "";
    const content = f.content ?? "";
    if (!content) continue;
    if (base === "package.json") {
      try {
        const pkg = JSON.parse(content) as Record<string, Record<string, string>>;
        for (const section of ["dependencies", "devDependencies"]) {
          for (const [name, version] of Object.entries(pkg[section] ?? {})) {
            const declared = String(version);
            // A range (^4.17.20) is NOT a resolved version. Only an exact pin resolves here;
            // lockfiles below fill in the real resolved version.
            const exact = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(declared.trim());
            push({ ecosystem: "npm", packageName: name, declaredVersion: declared, resolvedVersion: exact ? declared.trim() : null, manifestPath: f.path });
          }
        }
      } catch { /* invalid manifest reported by docs/config checks */ }
    } else if (base === "requirements.txt") {
      for (const line of content.split("\n")) {
        const m = line.trim().match(/^([A-Za-z0-9_.\-]+)\s*(==|>=|~=)?\s*([0-9][^\s;#]*)?/);
        if (m && !line.trim().startsWith("#")) push({ ecosystem: "PyPI", packageName: m[1], declaredVersion: m[3] ?? null, resolvedVersion: m[2] === "==" ? m[3] ?? null : null, manifestPath: f.path });
      }
    } else if (base === "pyproject.toml" || base === "Pipfile") {
      for (const m of content.matchAll(/"?([A-Za-z0-9_.\-]+)"?\s*=\s*"[~^>=<]*([0-9][^"]*)"/g)) {
        if (!["name","version","python"].includes(m[1].toLowerCase())) push({ ecosystem: "PyPI", packageName: m[1], declaredVersion: m[2], resolvedVersion: m[2], manifestPath: f.path });
      }
    } else if (base === "pom.xml") {
      for (const m of content.matchAll(/<dependency>[\s\S]*?<groupId>([^<]+)<\/groupId>[\s\S]*?<artifactId>([^<]+)<\/artifactId>(?:[\s\S]*?<version>([^<]+)<\/version>)?/g)) {
        push({ ecosystem: "Maven", packageName: `${m[1].trim()}:${m[2].trim()}`, declaredVersion: m[3]?.trim() ?? null, resolvedVersion: m[3]?.trim() && !m[3].includes("$") ? m[3].trim() : null, manifestPath: f.path });
      }
    } else if (base === "go.mod") {
      for (const m of content.matchAll(/^\s*([\w./\-]+)\s+v([0-9][^\s]*)/gm)) push({ ecosystem: "Go", packageName: m[1], declaredVersion: m[2], resolvedVersion: m[2], manifestPath: f.path });
    } else if (base === "Cargo.toml") {
      for (const m of content.matchAll(/^([A-Za-z0-9_\-]+)\s*=\s*"[~^>=<]*([0-9][^"]*)"/gm)) push({ ecosystem: "crates.io", packageName: m[1], declaredVersion: m[2], resolvedVersion: null, manifestPath: f.path });
    } else if (base.endsWith(".csproj")) {
      for (const m of content.matchAll(/PackageReference\s+Include="([^"]+)"\s+Version="([^"]+)"/g)) push({ ecosystem: "NuGet", packageName: m[1], declaredVersion: m[2], resolvedVersion: /^[0-9]/.test(m[2]) && !/[*\[\]()]/ .test(m[2]) ? m[2] : null, manifestPath: f.path });
    }
  }
  // Lockfiles provide the real resolved versions (package-lock.json, yarn.lock,
  // pnpm-lock.yaml, poetry.lock, Cargo.lock). Declared ranges stay unresolved
  // without lockfile evidence and are never reported vulnerability-free.
  const lockResolved = new Map<string, string>();
  for (const f of files) {
    const base = f.path.split("/").pop() ?? ""; const content = f.content ?? ""; if (!content) continue;
    if (base === "package-lock.json") {
      try {
        const lock = JSON.parse(content) as { packages?: Record<string, { version?: string }>; dependencies?: Record<string, { version?: string }> };
        for (const [path, info] of Object.entries(lock.packages ?? {})) {
          const name = path.split("node_modules/").pop(); if (name && info.version) lockResolved.set(`npm:${name}`, info.version);
        }
        for (const [name, info] of Object.entries(lock.dependencies ?? {})) if (info.version) lockResolved.set(`npm:${name}`, info.version);
      } catch { /* malformed lockfile: versions stay unresolved */ }
    } else if (base === "yarn.lock") {
      for (const m of content.matchAll(/^"?(@?[A-Za-z0-9_./-]+)@[^"\n]*"?:\n\s+version[: ]+"?([0-9][^"\s]*)/gm)) lockResolved.set(`npm:${m[1]}`, m[2]);
    } else if (base === "pnpm-lock.yaml") {
      for (const m of content.matchAll(/^\s{2}\/?(@?[A-Za-z0-9_./-]+)@([0-9][^:\s(]*)/gm)) lockResolved.set(`npm:${m[1]}`, m[2]);
    } else if (base === "poetry.lock" || base === "Cargo.lock") {
      const eco = base === "poetry.lock" ? "PyPI" : "crates.io";
      for (const m of content.matchAll(/\[\[package\]\]\nname = "([^"]+)"\nversion = "([^"]+)"/g)) lockResolved.set(`${eco}:${m[1]}`, m[2]);
    }
  }
  for (const d of deps) {
    const locked = lockResolved.get(`${d.ecosystem}:${d.packageName}`);
    if (locked) d.resolvedVersion = locked;
  }
  // Dedupe by ecosystem+package+manifest, keep first.
  const seen = new Set<string>(); return deps.filter((d) => { const k = `${d.ecosystem}:${d.packageName}:${d.manifestPath}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

/** Map an OSV querybatch response onto deps. Provider failure => advisoryStatus provider_failed, never "clean". */
export function applyOsvResults(deps: DepRecord[], results: { vulns?: { id: string; summary?: string; severity?: unknown; affected?: unknown }[] }[] | null): DepRecord[] {
  if (!results) return deps.map((d) => ({ ...d, advisoryStatus: d.resolvedVersion ? "provider_failed" : "unsupported" }));
  return deps.map((d, i) => {
    if (!d.resolvedVersion) return { ...d, advisoryStatus: "unsupported" };
    const vulns = results[i]?.vulns ?? [];
    return { ...d, advisoryStatus: vulns.length ? "vulnerable" : "clean",
      vulnerabilityIds: vulns.map((v) => v.id),
      advisories: vulns.map((v) => ({ id: v.id, summary: v.summary ?? "", url: `https://osv.dev/vulnerability/${v.id}` })) };
  });
}

export function findCycles(edges: HealthEdge[]): string[][] {
  const graph = new Map<string, string[]>();
  for (const e of edges) if (e.targetPath) { const a = graph.get(e.sourcePath) ?? []; a.push(e.targetPath); graph.set(e.sourcePath, a); }
  const cycles: string[][] = []; const state = new Map<string, number>(); const stack: string[] = [];
  const visit = (node: string) => {
    state.set(node, 1); stack.push(node);
    for (const next of graph.get(node) ?? []) {
      if (state.get(next) === 1) { const cyc = stack.slice(stack.indexOf(next)); if (cycles.length < 20) cycles.push([...cyc, next]); }
      else if (!state.has(next)) visit(next);
    }
    stack.pop(); state.set(node, 2);
  };
  for (const n of graph.keys()) if (!state.has(n)) visit(n);
  return cycles;
}

export interface HealthResult {
  findings: Finding[]; metrics: Metric[]; dependencies: DepRecord[];
  scores: Record<string, { score: number | null; state: string; completeness: number }>;
  overallScore: number | null; completeness: number; summary: Record<string, unknown>;
}
export function analyzeHealth(input: HealthInput, osvResults?: Parameters<typeof applyOsvResults>[1]): HealthResult {
  const findings: Finding[] = []; const metrics: Metric[] = [];
  const files = input.files; const codeFiles = files.filter((f) => CODE_EXT.test(f.path) && !TEST_RE.test(f.path));
  const testFiles = files.filter((f) => TEST_RE.test(f.path));
  const add = (f: Finding) => findings.push(f);
  const metric = (dimension: string, name: string, value: number | null, unit: string, state: string, method: string, source = "project index", confidence = "high") =>
    metrics.push({ dimension, name, value, unit, state, method, source, confidence });

  // Maintainability / complexity
  const totalLoc = codeFiles.reduce((a, f) => a + f.lineCount, 0);
  metric("maintainability", "source_files", codeFiles.length, "files", "measured", "indexed code files");
  metric("maintainability", "lines_of_code", totalLoc, "lines", "measured", "sum of indexed line counts");
  metric("maintainability", "average_file_lines", codeFiles.length ? Math.round(totalLoc / codeFiles.length) : null, "lines", codeFiles.length ? "measured" : "not_available", "LOC / files");
  let complexitySum = 0, complexityFiles = 0, maxComplexity = 0;
  for (const f of codeFiles) {
    if (f.lineCount > 800) add({ findingKey: `large-file:${f.path}`, category: "maintainability", severity: f.lineCount > 2000 ? "high" : "medium", confidence: "verified", title: `Oversized file (${f.lineCount} lines)`, description: "Large files are hard to review and change safely.", impact: "Review and regression risk", filePath: f.path, symbolName: null, startLine: 1, endLine: f.lineCount, evidence: [`${f.lineCount} lines`], ruleId: "large-file", remediation: "Split by responsibility.", effortEstimate: "estimate: 0.5-2 days" });
    if (f.analysisStatus === "error" || f.analysisStatus === "basic") add({ findingKey: `parse:${f.path}`, category: "reliability", severity: "low", confidence: "verified", title: "File only partially parsed", description: `Parser status: ${f.analysisStatus}. Symbols/edges for this file may be incomplete.`, impact: "Analysis completeness", filePath: f.path, symbolName: null, startLine: null, endLine: null, evidence: [f.analysisStatus], ruleId: "partial-parse", remediation: "Check syntax / parser support for this file.", effortEstimate: "estimate: <1 hour" });
    if (f.content) {
      const c = cyclomaticApprox(f.content); complexitySum += c; complexityFiles++; maxComplexity = Math.max(maxComplexity, c);
      if (c > 60) add({ findingKey: `complexity:${f.path}`, category: "complexity", severity: c > 120 ? "high" : "medium", confidence: "medium", title: `High approximate cyclomatic complexity (${c})`, description: "Branch-count approximation over the whole file (documented in HEALTH_METRICS.md).", impact: "Testing and change risk", filePath: f.path, symbolName: null, startLine: 1, endLine: f.lineCount, evidence: [`approx complexity ${c}`], ruleId: "file-complexity", remediation: "Extract functions / simplify branching in hotspots.", effortEstimate: "estimate: 0.5-3 days" });
      const nest = nestingDepth(f.content);
      if (nest > 8) add({ findingKey: `nesting:${f.path}`, category: "complexity", severity: "medium", confidence: "medium", title: `Deep nesting (${nest} levels)`, description: "Brace-depth approximation.", impact: "Readability", filePath: f.path, symbolName: null, startLine: null, endLine: null, evidence: [`max depth ${nest}`], ruleId: "deep-nesting", remediation: "Use guard clauses / extract helpers.", effortEstimate: "estimate: hours" });
    }
  }
  metric("complexity", "avg_file_complexity_approx", complexityFiles ? Math.round(complexitySum / complexityFiles) : null, "branches", complexityFiles ? "partially_measured" : "not_available", "1 + branch keywords/operators per file");
  metric("complexity", "max_file_complexity_approx", complexityFiles ? maxComplexity : null, "branches", complexityFiles ? "partially_measured" : "not_available", "branch-count approximation");
  for (const s of input.symbols) {
    const len = s.endLine - s.startLine + 1;
    if ((s.kind === "function" || s.kind === "method") && len > 120) add({ findingKey: `large-fn:${s.filePath}:${s.name}`, category: "maintainability", severity: len > 300 ? "high" : "medium", confidence: "verified", title: `Oversized function ${s.name} (${len} lines)`, description: "Long functions mix responsibilities.", impact: "Change risk", filePath: s.filePath, symbolName: s.name, startLine: s.startLine, endLine: s.endLine, evidence: [`${len} lines`], ruleId: "large-function", remediation: "Extract cohesive helpers.", effortEstimate: "estimate: hours" });
    if (s.kind === "class" && len > 600) add({ findingKey: `large-class:${s.filePath}:${s.name}`, category: "maintainability", severity: "medium", confidence: "verified", title: `Oversized class ${s.name} (${len} lines)`, description: "Large classes tend to accumulate unrelated duties.", impact: "Coupling", filePath: s.filePath, symbolName: s.name, startLine: s.startLine, endLine: s.endLine, evidence: [`${len} lines`], ruleId: "large-class", remediation: "Split by responsibility.", effortEstimate: "estimate: 1-3 days" });
  }
  // Coupling
  const fanOut = new Map<string, number>(), fanIn = new Map<string, number>();
  for (const e of input.edges) if (e.targetPath) { fanOut.set(e.sourcePath, (fanOut.get(e.sourcePath) ?? 0) + 1); fanIn.set(e.targetPath, (fanIn.get(e.targetPath) ?? 0) + 1); }
  for (const [path, n] of fanOut) if (n > 25) add({ findingKey: `fanout:${path}`, category: "architecture", severity: "medium", confidence: "verified", title: `High fan-out (${n} dependencies)`, description: "This module depends on many others.", impact: "Change ripple", filePath: path, symbolName: null, startLine: null, endLine: null, evidence: [`fan-out ${n}`], ruleId: "high-fan-out", remediation: "Introduce a facade / split responsibilities.", effortEstimate: "estimate: 0.5-2 days" });
  for (const [path, n] of fanIn) if (n > 40) add({ findingKey: `fanin:${path}`, category: "architecture", severity: "low", confidence: "verified", title: `High fan-in (${n} dependents)`, description: "Many modules depend on this file; changes ripple widely.", impact: "Blast radius", filePath: path, symbolName: null, startLine: null, endLine: null, evidence: [`fan-in ${n}`], ruleId: "high-fan-in", remediation: "Keep its public surface small and stable.", effortEstimate: "estimate: review only" });
  metric("architecture", "max_fan_out", fanOut.size ? Math.max(...fanOut.values()) : 0, "edges", "measured", "dependency graph");
  metric("architecture", "max_fan_in", fanIn.size ? Math.max(...fanIn.values()) : 0, "edges", "measured", "dependency graph");
  // Cycles + orphans + unresolved
  const cycles = findCycles(input.edges);
  metric("architecture", "circular_dependencies", cycles.length, "cycles", "measured", "DFS over verified/inferred import graph");
  for (const cyc of cycles.slice(0, 10)) add({ findingKey: `cycle:${[...cyc].sort().join(">")}`, category: "architecture", severity: "medium", confidence: "verified", title: "Circular dependency", description: cyc.join(" → "), impact: "Build/test isolation, change ripple", filePath: cyc[0], symbolName: null, startLine: null, endLine: null, evidence: cyc, ruleId: "circular-dependency", remediation: "Extract shared code or invert one dependency.", effortEstimate: "estimate: hours-days" });
  const connected = new Set<string>(); for (const e of input.edges) { connected.add(e.sourcePath); if (e.targetPath) connected.add(e.targetPath); }
  const orphans = codeFiles.filter((f) => !connected.has(f.path) && !/index\.[a-z]+$|main\.[a-z]+$|page\.tsx$|route\.ts$/.test(f.path));
  metric("architecture", "orphan_candidates", orphans.length, "files", "partially_measured", "code files with no graph edges (dynamic/framework entrypoints may be false positives)");
  for (const f of orphans.slice(0, 15)) add({ findingKey: `orphan:${f.path}`, category: "maintainability", severity: "info", confidence: "low", title: "Candidate dead/orphaned module", description: "No import edges found. Dynamic imports, framework routes and plugins can make this a false positive — candidate only, never auto-delete.", impact: "Possible dead code", filePath: f.path, symbolName: null, startLine: 1, endLine: f.lineCount, evidence: ["no graph edges"], ruleId: "orphan-candidate", remediation: "Confirm it is unused before removing.", effortEstimate: "estimate: <1 hour to verify" });
  const unresolved = input.edges.filter((e) => !e.targetPath && !e.targetExternal && e.kind === "import");
  metric("reliability", "unresolved_imports", unresolved.length, "imports", "measured", "dependency resolver output");
  // Security + reliability content rules (secrets masked)
  for (const f of files) {
    if (!f.content || f.isSensitive) continue;
    for (const rule of SECURITY_RULES) {
      const m = rule.re.exec(f.content);
      if (m) add({ findingKey: `${rule.id}:${f.path}`, category: "security", severity: rule.severity, confidence: rule.id === "private-key" ? "verified" : "medium", title: rule.title, description: `${rule.cwe}. Pattern match only — confirm data flow before treating as exploitable. Matched text masked: ${maskSecret(m[0].slice(0, 40))}`, impact: "Security review", filePath: f.path, symbolName: null, startLine: lineOf(f.content, m.index), endLine: lineOf(f.content, m.index), evidence: [rule.cwe, `line ${lineOf(f.content, m.index)}`], ruleId: rule.id, remediation: rule.fix, effortEstimate: "estimate: hours" });
    }
    for (const rule of RELIABILITY_RULES) {
      const m = rule.re.exec(f.content);
      if (m) add({ findingKey: `${rule.id}:${f.path}`, category: rule.id === "todo-fixme" ? "technical_debt" : "reliability", severity: rule.severity, confidence: "medium", title: rule.title, description: "Pattern-based candidate; confirm in context.", impact: "Reliability", filePath: f.path, symbolName: null, startLine: lineOf(f.content, m.index), endLine: lineOf(f.content, m.index), evidence: [`line ${lineOf(f.content, m.index)}`], ruleId: rule.id, remediation: rule.fix, effortEstimate: "estimate: <1 hour" });
    }
    if (/\.github\/workflows\//.test(f.path) && /pull_request_target/.test(f.content) && /actions\/checkout/.test(f.content))
      add({ findingKey: `gha-pr-target:${f.path}`, category: "security", severity: "high", confidence: "medium", title: "Dangerous GitHub Actions pattern (pull_request_target + checkout)", description: "CWE-829. Running untrusted PR code with privileged context can leak secrets.", impact: "CI supply-chain", filePath: f.path, symbolName: null, startLine: null, endLine: null, evidence: ["pull_request_target"], ruleId: "gha-dangerous-trigger", remediation: "Use pull_request for untrusted code; keep secrets out of PR jobs.", effortEstimate: "estimate: hours" });
  }
  // Dependencies + OSV
  let dependencies = parseManifests(files);
  dependencies = applyOsvResults(dependencies, osvResults === undefined ? null : osvResults);
  const vulnDeps = dependencies.filter((d) => d.advisoryStatus === "vulnerable");
  const osvFailed = dependencies.some((d) => d.advisoryStatus === "provider_failed");
  metric("dependency", "dependencies", dependencies.length, "packages", dependencies.length ? "measured" : "not_available", "manifest parsing (npm/PyPI/Maven/Go/Cargo/NuGet)");
  metric("dependency", "vulnerable_dependencies", osvFailed ? null : vulnDeps.length, "packages", osvFailed ? "failed" : dependencies.length ? "measured" : "not_available", "OSV querybatch", "OSV");
  for (const d of vulnDeps) add({ findingKey: `vuln:${d.ecosystem}:${d.packageName}`, category: "dependency", severity: "high", confidence: "verified", title: `Vulnerable dependency ${d.packageName}@${d.resolvedVersion}`, description: `Advisories: ${d.vulnerabilityIds.join(", ")}`, impact: "Known vulnerability exposure", filePath: d.manifestPath, symbolName: d.packageName, startLine: null, endLine: null, evidence: d.vulnerabilityIds, ruleId: "osv-vulnerability", remediation: d.fixedVersion ? `Upgrade to ${d.fixedVersion}.` : "Upgrade to a fixed version per advisory.", effortEstimate: "estimate: hours" });
  if (osvFailed) add({ findingKey: "osv-provider-failed", category: "dependency", severity: "info", confidence: "verified", title: "Vulnerability provider unavailable", description: "OSV could not be queried; vulnerability count is unknown, NOT zero.", impact: "Evidence completeness", filePath: null, symbolName: null, startLine: null, endLine: null, evidence: ["provider_failed"], ruleId: "osv-unavailable", remediation: "Re-run the scan when the provider is reachable.", effortEstimate: "n/a" });
  // Testing
  const discoveredTests = testFiles.length;
  metric("testing", "test_files", discoveredTests, "files", "measured", "test path patterns");
  metric("testing", "test_to_source_ratio", codeFiles.length ? Math.round((discoveredTests / codeFiles.length) * 100) : null, "%", codeFiles.length ? "measured" : "not_available", "test files / source files");
  metric("testing", "ci_checks_total", input.ci ? input.ci.total : null, "checks", input.ci ? "measured" : "not_available", "GitHub CI evidence from verification runs", "GitHub Actions");
  metric("testing", "ci_checks_passed", input.ci ? input.ci.passed : null, "checks", input.ci ? "measured" : "not_available", "executed checks only; discovered != executed", "GitHub Actions");
  metric("testing", "line_coverage", input.coverage?.lineCoverage ?? null, "%", input.coverage?.lineCoverage != null ? "measured" : "not_available",
    input.coverage ? `uploaded ${input.coverage.format} coverage report for this revision` : "no coverage report (LCOV/Cobertura/JaCoCo/Istanbul) — coverage data unavailable, never fabricated");
  metric("testing", "branch_coverage", input.coverage?.branchCoverage ?? null, "%", input.coverage?.branchCoverage != null ? "measured" : "not_available", "coverage report");
  if (codeFiles.length >= 10 && discoveredTests === 0) add({ findingKey: "no-tests", category: "testing", severity: "high", confidence: "verified", title: "No test files discovered", description: "Repository has source files but no discovered tests.", impact: "Regression risk", filePath: null, symbolName: null, startLine: null, endLine: null, evidence: [`${codeFiles.length} source files, 0 test files`], ruleId: "no-tests", remediation: "Add tests for critical paths first.", effortEstimate: "estimate: days" });
  // Documentation
  const hasReadme = files.some((f) => /(^|\/)README(\.md)?$/i.test(f.path));
  const docFiles = files.filter((f) => /\.md$/i.test(f.path)).length;
  metric("documentation", "doc_files", docFiles, "files", "measured", "markdown files in index");
  metric("documentation", "readme_present", hasReadme ? 1 : 0, "bool", "measured", "README presence");
  if (!hasReadme) add({ findingKey: "no-readme", category: "documentation", severity: "medium", confidence: "verified", title: "No README found", description: "New contributors have no entry point.", impact: "Onboarding", filePath: null, symbolName: null, startLine: null, endLine: null, evidence: ["no README in index"], ruleId: "missing-readme", remediation: "Add a README with setup and usage.", effortEstimate: "estimate: hours" });
  metric("documentation", "doc_issues", (input.docIssues ?? []).length, "issues", "measured", "existing documentation checker");
  // Evolution / stale
  metric("evolution", "revision_pinned", input.revisionSha ? 1 : 0, "bool", input.revisionSha ? "measured" : "stale", "indexed commit SHA presence");
  // Scores: 100 - severity penalties per dimension, only when measured.
  const penalty: Record<string, number> = { critical: 25, high: 12, medium: 5, low: 2, info: 0.5 };
  const scores: HealthResult["scores"] = {};
  for (const dim of DIMENSIONS) {
    const dimFindings = findings.filter((f) => f.category === dim || (dim === "technical_debt" && f.category === "technical_debt"));
    const dimMetrics = metrics.filter((m) => m.dimension === dim);
    const measured = dimMetrics.filter((m) => m.state === "measured" || m.state === "partially_measured").length;
    const completeness = dimMetrics.length ? Math.round((measured / dimMetrics.length) * 100) : 0;
    let state = "measured";
    if (dim === "dependency" && osvFailed) state = "failed";
    else if (!dimMetrics.length || measured === 0) state = "not_available";
    else if (completeness < 100) state = "partially_measured";
    const score = state === "not_available" || state === "failed" ? null
      : Math.max(0, Math.round(100 - dimFindings.reduce((a, f) => a + (penalty[f.severity] ?? 0), 0)));
    scores[dim] = { score, state, completeness };
  }
  // Scoring model v2 (documented weights): unavailable dimensions are NOT
  // silently dropped — overall is weighted over measured dimensions and the
  // completeness % is reported separately; below 50% completeness the
  // overall score is withheld (null) instead of looking misleadingly high.
  const WEIGHTS: Record<string, number> = { security: 3, dependency: 3, reliability: 2, maintainability: 2, architecture: 2, testing: 2, complexity: 1, documentation: 1, technical_debt: 1, evolution: 1 };
  const completenessEarly = Math.round(Object.values(scores).reduce((a, s) => a + s.completeness, 0) / DIMENSIONS.length);
  let weighted = 0, weightSum = 0;
  for (const dim of DIMENSIONS) { const sc = scores[dim].score; if (sc !== null) { weighted += sc * WEIGHTS[dim]; weightSum += WEIGHTS[dim]; } }
  const overallScore = weightSum && completenessEarly >= 50 ? Math.round(weighted / weightSum) : null;
  const completeness = Math.round(Object.values(scores).reduce((a, s) => a + s.completeness, 0) / DIMENSIONS.length);
  const bySeverity = (sev: string) => findings.filter((f) => f.severity === sev).length;
  return { findings, metrics, dependencies, scores, overallScore, completeness,
    summary: { sourceFiles: codeFiles.length, testFiles: discoveredTests, totalLoc, findings: findings.length,
      critical: bySeverity("critical"), high: bySeverity("high"), medium: bySeverity("medium"), low: bySeverity("low"),
      cycles: cycles.length, vulnerableDependencies: osvFailed ? null : vulnDeps.length, osvStatus: osvFailed ? "provider_failed" : "ok",
      coverage: input.coverage?.lineCoverage ?? "unavailable", revisionSha: input.revisionSha ?? null,
      truncated: input.truncated ?? null, partial: Boolean(input.truncated && (input.truncated.files > 0 || input.truncated.symbols > 0 || input.truncated.dependencies > 0)) } };
}

export interface GateConditions { maxCritical?: number; maxHigh?: number; minOverallScore?: number; maxVulnerableDependencies?: number; requireTests?: boolean }
export function evaluateGate(conditions: GateConditions, result: HealthResult): { status: string; details: { condition: string; passed: boolean | null; actual: unknown; threshold: unknown }[] } {
  const details: { condition: string; passed: boolean | null; actual: unknown; threshold: unknown }[] = [];
  const s = result.summary as Record<string, number | null>;
  const check = (name: string, actual: number | null | undefined, threshold: number | undefined, ok: (a: number, t: number) => boolean) => {
    if (threshold === undefined) return;
    details.push({ condition: name, passed: actual === null || actual === undefined ? null : ok(actual, threshold), actual: actual ?? null, threshold });
  };
  check("maxCritical", s.critical, conditions.maxCritical, (a, t) => a <= t);
  check("maxHigh", s.high, conditions.maxHigh, (a, t) => a <= t);
  check("minOverallScore", result.overallScore, conditions.minOverallScore, (a, t) => a >= t);
  check("maxVulnerableDependencies", s.vulnerableDependencies, conditions.maxVulnerableDependencies, (a, t) => a <= t);
  if (conditions.requireTests) details.push({ condition: "requireTests", passed: (s.testFiles ?? 0) > 0, actual: s.testFiles ?? 0, threshold: ">0" });
  if (!details.length) return { status: "not_computed", details };
  if (details.some((d) => d.passed === null)) return { status: "insufficient_evidence", details };
  return { status: details.every((d) => d.passed) ? "passed" : "failed", details };
}
export const DEFAULT_GATE: GateConditions = { maxCritical: 0, maxHigh: 5, maxVulnerableDependencies: 0, requireTests: true };

export interface RepolensConfig {
  excludePaths: string[]; testPaths: string[]; sourcePaths: string[];
  thresholds: { largeFileLines?: number; largeFunctionLines?: number };
  errors: string[];
}
/** Safe .repolens.yml subset parser: strict known keys only, size-bounded,
 *  no code execution, invalid fields reported instead of crashing. */
export function parseRepolensConfig(content: string | null | undefined): RepolensConfig {
  const cfg: RepolensConfig = { excludePaths: [], testPaths: [], sourcePaths: [], thresholds: {}, errors: [] };
  if (!content) return cfg;
  if (content.length > 65536) { cfg.errors.push("config exceeds 64KB limit; ignored"); return cfg; }
  let section = "";
  for (const rawLine of content.split("\n")) {
    const line = rawLine.replace(/#.*$/, "").trimEnd();
    if (!line.trim()) continue;
    const top = line.match(/^([a-z_]+):\s*(.*)$/);
    const item = line.match(/^\s*-\s*(.+)$/);
    if (top && !line.startsWith(" ")) {
      section = top[1];
      if (!["exclude_paths","test_paths","source_paths","thresholds"].includes(section)) cfg.errors.push(`unknown key: ${section}`);
      continue;
    }
    if (item && ["exclude_paths","test_paths","source_paths"].includes(section)) {
      const value = item[1].trim().replace(/^["']|["']$/g, "");
      if (value.includes("..") || value.startsWith("/")) { cfg.errors.push(`unsafe path rejected: ${value}`); continue; }
      (cfg as unknown as Record<string, string[]>)[section === "exclude_paths" ? "excludePaths" : section === "test_paths" ? "testPaths" : "sourcePaths"].push(value.slice(0, 200));
      continue;
    }
    const kv = line.match(/^\s+([a-z_]+):\s*([0-9]+)\s*$/);
    if (kv && section === "thresholds") {
      if (kv[1] === "large_file_lines") cfg.thresholds.largeFileLines = Math.min(100000, Number(kv[2]));
      else if (kv[1] === "large_function_lines") cfg.thresholds.largeFunctionLines = Math.min(100000, Number(kv[2]));
      else cfg.errors.push(`unknown threshold: ${kv[1]}`);
      continue;
    }
    cfg.errors.push(`unparseable line: ${line.trim().slice(0, 80)}`);
  }
  return cfg;
}
export interface CoverageResult { format: string; lineCoverage: number | null; branchCoverage: number | null; functionCoverage: number | null; linesCovered: number; linesTotal: number; files: string[] }
/** Parse an externally generated coverage report. Never executes repo code.
 *  Paths are validated (no traversal) and bounded. */
export function parseCoverageReport(content: string, formatHint?: string): CoverageResult {
  if (content.length > 5_000_000) throw new Error("Coverage report exceeds 5MB limit");
  const safePath = (p: string) => !p.includes("..") && !p.startsWith("/") && p.length <= 500;
  const pct = (covered: number, total: number) => total > 0 ? Math.round((covered / total) * 1000) / 10 : null;
  if (formatHint === "lcov" || /^SF:/m.test(content)) {
    let lf = 0, lh = 0, brf = 0, brh = 0, fnf = 0, fnh = 0; const files: string[] = [];
    for (const line of content.split("\n")) {
      if (line.startsWith("SF:")) { const p = line.slice(3).trim(); if (safePath(p) && files.length < 2000) files.push(p); }
      else if (line.startsWith("LF:")) lf += Number(line.slice(3)) || 0;
      else if (line.startsWith("LH:")) lh += Number(line.slice(3)) || 0;
      else if (line.startsWith("BRF:")) brf += Number(line.slice(4)) || 0;
      else if (line.startsWith("BRH:")) brh += Number(line.slice(4)) || 0;
      else if (line.startsWith("FNF:")) fnf += Number(line.slice(4)) || 0;
      else if (line.startsWith("FNH:")) fnh += Number(line.slice(4)) || 0;
    }
    if (!lf) throw new Error("Invalid LCOV report: no line data");
    return { format: "lcov", lineCoverage: pct(lh, lf), branchCoverage: pct(brh, brf), functionCoverage: pct(fnh, fnf), linesCovered: lh, linesTotal: lf, files };
  }
  if (formatHint === "istanbul" || content.trimStart().startsWith("{")) {
    let data: Record<string, { s?: Record<string, number>; b?: Record<string, number[]>; f?: Record<string, number> }>;
    try { data = JSON.parse(content); } catch { throw new Error("Invalid Istanbul JSON coverage report"); }
    let lt = 0, lc = 0, bt = 0, bc = 0, ft = 0, fc = 0; const files: string[] = [];
    for (const [path, cov] of Object.entries(data).slice(0, 2000)) {
      if (!safePath(path)) continue; files.push(path);
      for (const v of Object.values(cov.s ?? {})) { lt++; if (v > 0) lc++; }
      for (const arr of Object.values(cov.b ?? {})) for (const v of arr) { bt++; if (v > 0) bc++; }
      for (const v of Object.values(cov.f ?? {})) { ft++; if (v > 0) fc++; }
    }
    if (!lt) throw new Error("Invalid Istanbul report: no statement data");
    return { format: "istanbul", lineCoverage: pct(lc, lt), branchCoverage: pct(bc, bt), functionCoverage: pct(fc, ft), linesCovered: lc, linesTotal: lt, files };
  }
  if (/<coverage[\s>]/.test(content) || formatHint === "cobertura" || formatHint === "jacoco") {
    const isJacoco = /<report[\s>]/.test(content) || formatHint === "jacoco";
    if (isJacoco) {
      const m = content.match(/<counter type="LINE" missed="(\d+)" covered="(\d+)"/);
      const b = content.match(/<counter type="BRANCH" missed="(\d+)" covered="(\d+)"/);
      if (!m) throw new Error("Invalid JaCoCo report: no LINE counter");
      const covered = Number(m[2]), total = covered + Number(m[1]);
      return { format: "jacoco", lineCoverage: pct(covered, total),
        branchCoverage: b ? pct(Number(b[2]), Number(b[2]) + Number(b[1])) : null,
        functionCoverage: null, linesCovered: covered, linesTotal: total, files: [] };
    }
    const rate = content.match(/line-rate="([0-9.]+)"/); const brate = content.match(/branch-rate="([0-9.]+)"/);
    const valid = content.match(/lines-valid="(\d+)"/); const coveredM = content.match(/lines-covered="(\d+)"/);
    if (!rate) throw new Error("Invalid Cobertura report: no line-rate");
    return { format: "cobertura", lineCoverage: Math.round(Number(rate[1]) * 1000) / 10,
      branchCoverage: brate ? Math.round(Number(brate[1]) * 1000) / 10 : null, functionCoverage: null,
      linesCovered: coveredM ? Number(coveredM[1]) : 0, linesTotal: valid ? Number(valid[1]) : 0, files: [] };
  }
  throw new Error("Unsupported coverage format. Use LCOV, Cobertura, JaCoCo or Istanbul JSON.");
}
/** Real New Code gate: only findings absent from the baseline scan count.
 *  Missing baseline => insufficient_evidence, never overall fallback. */
export function isValidBaseline(b: { status: string; partial: boolean; revisionSha: string | null; completeness: number } | null, targetRevision: string | null): boolean {
  return Boolean(b && b.status === "completed" && !b.partial && b.revisionSha && targetRevision && b.revisionSha !== targetRevision && b.completeness >= 50);
}
export function evaluateNewCodeGate(conditions: GateConditions, result: HealthResult, baselineKeys: Set<string> | null, baselineValid = true) {
  if (!baselineKeys || !baselineValid) return { status: "insufficient_evidence", details: [{ condition: "baseline", passed: null, actual: baselineValid ? null : "partial/incomplete/same-revision baseline rejected", threshold: "previous completed non-partial scan at a different known revision required" }] };
  const fresh = result.findings.filter((f) => !baselineKeys.has(f.findingKey));
  const scoped: HealthResult = { ...result, findings: fresh,
    summary: { ...result.summary, critical: fresh.filter((f) => f.severity === "critical").length,
      high: fresh.filter((f) => f.severity === "high").length,
      vulnerableDependencies: fresh.some((f) => f.ruleId === "osv-vulnerability")
        ? fresh.filter((f) => f.ruleId === "osv-vulnerability").length
        : (result.summary.vulnerableDependencies === null ? null : 0) } };
  return evaluateGate(conditions, scoped);
}
