import { describe, expect, it } from "vitest";
import { verifyChange } from "@/lib/verification/engine";
import { rankMemories } from "@/lib/engineeringMemory/search";

describe("independent change verification",()=>{
 it("marks unexecuted tests as incomplete instead of claiming a pass",()=>{
  const result=verifyChange({files:[{path:"src/a.ts",status:"modified",baseContent:"export const a=1",headContent:"export const a=2"}],tests:[],memories:[],baseSha:"base",headSha:"head"});
  expect(result.readiness).toBe("insufficient_evidence");
  expect(result.checks.find(c=>c.id==="test-execution")?.status).toBe("not_run");
  expect(result.findings.some(f=>f.category==="missing_test")).toBe(true);
 });
 it("reports a high-signal dynamic evaluation pattern with a line reference",()=>{
  const result=verifyChange({files:[{path:"src/unsafe.ts",status:"modified",baseContent:"",headContent:"const value = eval(input);"}],tests:[{path:"tests/unsafe.test.ts"}],memories:[],baseSha:"b",headSha:"h"});
  expect(result.findings.some(f=>f.title==="Dynamic code evaluation detected"&&f.startLine===1&&f.confidence==="medium")).toBe(true);
 });
 it("uses accepted engineering memories as review reminders only for associated changed files",()=>{
  const result=verifyChange({files:[{path:"src/db.ts",status:"modified",baseContent:"x",headContent:"y"}],tests:[{}],memories:[{id:"m1",category:"decision",title:"DB access convention",description:"Use repository service",confidence:"explicit",status:"accepted",stale:false,filePathsJson:'["src/db.ts"]'}],baseSha:"b",headSha:"h"});
  expect(result.findings.some(f=>f.category==="architectural_violation"&&f.confidence==="low")).toBe(true);
 });
});
describe("engineering memory retrieval",()=>{
 it("ranks accepted memories with matching file paths and terms",()=>{
  const now=new Date();
  const items=[{id:"1",category:"decision",title:"Database access",description:"Use repository layer",reasoning:null,status:"accepted",confidence:"explicit",sourceType:"developer",sourceRef:null,evidenceJson:"[]",filePathsJson:'["src/db.ts"]',symbolsJson:"[]",relatedPr:null,revision:null,stale:false,createdAt:now,verifiedAt:now},{id:"2",category:"implementation_note",title:"CSS layout",description:"Grid spacing",reasoning:null,status:"proposed",confidence:"explicit",sourceType:"developer",sourceRef:null,evidenceJson:"[]",filePathsJson:"[]",symbolsJson:"[]",relatedPr:null,revision:null,stale:false,createdAt:now,verifiedAt:null}];
  const result=rankMemories(items,"database src/db.ts");
  expect(result[0].id).toBe("1");
 });
});
