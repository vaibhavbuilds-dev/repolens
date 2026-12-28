export type VerificationCheck = { id: string; label: string; status: "passed" | "failed" | "needs_review" | "not_run" | "blocked"; detail: string };
export type VerificationFindingInput = { category: string; severity: string; confidence: string; status: string; title: string; explanation: string; filePath?: string; symbolName?: string; startLine?: number; endLine?: number; evidence: string[]; recommendation?: string };
type Snapshot = { path: string; status: string; baseContent: string | null; headContent: string | null };
type MemoryContext = Array<{ id: string; category: string; title: string; description: string; confidence: string; status: string; stale: boolean; filePathsJson: string }>;

export function verifyChange(input: { files: Snapshot[]; tests: unknown[]; memories: MemoryContext; baseSha: string; headSha: string }) {
 const findings: VerificationFindingInput[] = [];
 const source = input.files.filter(f => /\.(ts|tsx|js|jsx|mjs|cjs)$/i.test(f.path));
 const available = source.filter(f => f.status !== "removed" && typeof f.headContent === "string");
 const missingBase = source.filter(f => f.status !== "added" && typeof f.baseContent !== "string");
 const checks: VerificationCheck[] = [
  {id:"snapshots",label:"Source snapshot availability",status:missingBase.length || available.length !== source.filter(f=>f.status!=="removed").length ? "needs_review":"passed",detail:available.length+" head source snapshots and "+(source.length-missingBase.length)+" base snapshots available."},
  {id:"static-review",label:"Evidence-based source pattern review",status:available.length?"passed":"not_run",detail:available.length?"Supported JavaScript/TypeScript snapshots inspected for selected high-signal unsafe patterns.":"No supported source snapshots available."},
  {id:"test-association",label:"Affected test association",status:input.tests.length?"passed":"needs_review",detail:input.tests.length+" affected test associations found in the indexed dependency graph."},
  {id:"test-execution",label:"Test execution",status:"not_run",detail:"Untrusted repository scripts are not executed by this web request. Use isolated CI to verify behavior."},
  {id:"memory-context",label:"Engineering memory context",status:"passed",detail:input.memories.length+" relevant memory items retrieved."}
 ];
 for(const file of available){
  const content=file.headContent??"";
  const patterns=[
   {regex:/\beval\s*\(/g,title:"Dynamic code evaluation detected",detail:"The changed source contains eval(). Review the input source and trust boundary.",severity:"high",recommendation:"Avoid eval; use explicit parsing or constrained interpretation."},
   {regex:/\bnew\s+Function\s*\(/g,title:"Dynamic Function constructor detected",detail:"The changed source constructs executable code dynamically. Review its input boundary.",severity:"high",recommendation:"Replace dynamic code generation with explicit control flow."},
   {regex:/dangerouslySetInnerHTML\s*=\s*\{/g,title:"Raw HTML injection sink detected",detail:"The changed source uses dangerouslySetInnerHTML. Verify supplied HTML is trusted or sanitized.",severity:"medium",recommendation:"Sanitize untrusted HTML or avoid raw HTML injection."},
   {regex:/\b(child_process|execSync|spawnSync)\b/g,title:"Process execution API referenced",detail:"The changed source references process execution. Review argument construction and trust boundaries.",severity:"medium",recommendation:"Use argument arrays and strict allowlists; avoid shell interpolation."}
  ];
  for(const p of patterns){p.regex.lastIndex=0;const m=p.regex.exec(content);if(m){const line=content.slice(0,m.index).split("\n").length;findings.push({category:"security_concern",severity:p.severity,confidence:"medium",status:"needs_review",title:p.title,explanation:p.detail,filePath:file.path,startLine:line,endLine:line,evidence:["Pattern matched at "+file.path+":"+line+".","Static heuristic only; not proof of exploitability."],recommendation:p.recommendation});}}
  const todo=content.split("\n").findIndex(line=>/\b(TODO|FIXME)\b/.test(line));
  if(todo>=0)findings.push({category:"unverified_behavior",severity:"info",confidence:"low",status:"needs_review",title:"Unresolved implementation marker",explanation:"The changed source contains a TODO or FIXME marker; confirm whether work is intentionally deferred.",filePath:file.path,startLine:todo+1,endLine:todo+1,evidence:["TODO/FIXME marker found in the head snapshot."],recommendation:"Resolve the marker or document why it remains."});
 }
 if(!input.tests.length)findings.push({category:"missing_test",severity:"medium",confidence:"medium",status:"needs_review",title:"No affected tests identified",explanation:"The indexed dependency graph did not associate tests with this change. The graph may be incomplete; this does not prove tests do not exist.",evidence:["No test association returned by PR Impact analysis."],recommendation:"Add or identify regression tests and verify them in CI."});
 for(const memory of input.memories){if(memory.stale||memory.status!=="accepted")continue;let paths:string[]=[];try{paths=JSON.parse(memory.filePathsJson) as string[]}catch{}const matched=paths.filter(path=>input.files.some(file=>file.path===path));if(matched.length)findings.push({category:"architectural_violation",severity:"medium",confidence:"low",status:"needs_review",title:"Review applicable engineering memory: "+memory.title,explanation:"An accepted repository memory is associated with changed paths: "+matched.join(", ")+". This is a review reminder, not an asserted violation.",filePath:matched[0],evidence:["Engineering memory "+memory.id+": "+memory.description],recommendation:"Compare the change against this decision and confirm whether it still applies."});}
 const passed=checks.filter(c=>c.status==="passed").length;
 const coverage=Math.round(checks.filter(c=>c.status!=="not_run"&&c.status!=="blocked").length/checks.length*100);
 const penalty=findings.reduce((sum,f)=>sum+(f.severity==="critical"?30:f.severity==="high"?15:f.severity==="medium"?7:f.severity==="low"?3:1),0);
 const score=Math.max(0,Math.min(100,Math.round(passed/checks.length*100)-penalty));
 const incomplete=checks.some(c=>["not_run","blocked","needs_review"].includes(c.status));
 const readiness=incomplete?"insufficient_evidence":findings.length?"ready_with_warnings":"ready_for_review";
 return {score,coverage,readiness,status:incomplete?"incomplete":"completed",summary:incomplete?"Verification is incomplete; inspect unrun checks and evidence gaps before merging.":findings.length?"Verification completed with findings that require review.":"Available verification checks passed.",checks,findings,baseSha:input.baseSha,headSha:input.headSha};
}