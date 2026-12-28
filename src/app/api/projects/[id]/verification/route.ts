import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireProjectAccess } from "@/lib/authz";
import { verifyChange } from "@/lib/verification/engine";
import { rankMemories } from "@/lib/engineeringMemory/search";
export const runtime="nodejs";
export const maxDuration=60;
export async function POST(request:Request,context:{params:Promise<{id:string}>}){
 try{
  const {id}=await context.params;const access=await requireProjectAccess(id);if(!access.ok)return access.response;
  const body=await request.json().catch(()=>({})) as {pullRequestNumber?:number};
  if(!Number.isSafeInteger(body.pullRequestNumber)||!body.pullRequestNumber||body.pullRequestNumber<1)return NextResponse.json({error:{code:"INVALID_PR_NUMBER",message:"Provide a valid pullRequestNumber."}},{status:400});
  const pr=await prisma.pullRequestRecord.findFirst({where:{projectId:id,number:body.pullRequestNumber},include:{revisions:{orderBy:{createdAt:"desc"},take:1,include:{files:true,analysis:true}}}});
  const revision=pr?.revisions[0];if(!revision||revision.status!=="completed"||!revision.analysis)return NextResponse.json({error:{code:"PR_ANALYSIS_REQUIRED",message:"Run PR Impact Intelligence for this pull request first. Verification requires its pinned snapshots."}},{status:409});
  let tests:unknown[]=[];try{tests=JSON.parse(revision.analysis.testsJson) as unknown[]}catch{}
  const memories=await prisma.engineeringMemory.findMany({where:{projectId:id},orderBy:{updatedAt:"desc"},take:300});
  const relevant=rankMemories(memories,[pr.title,...revision.files.map(f=>f.path)].join(" "),12);
  const result=verifyChange({files:revision.files,tests,memories:relevant,baseSha:revision.baseSha,headSha:revision.headSha});
  const run=await prisma.verificationRun.create({data:{projectId:id,pullRequestId:pr.id,revisionId:revision.id,baseSha:revision.baseSha,headSha:revision.headSha,status:result.status,readiness:result.readiness,score:result.score,coverage:result.coverage,summary:result.summary,checksJson:JSON.stringify(result.checks),findings:{create:result.findings.map(f=>({category:f.category,severity:f.severity,confidence:f.confidence,status:f.status,title:f.title,explanation:f.explanation,filePath:f.filePath,symbolName:f.symbolName,startLine:f.startLine,endLine:f.endLine,evidenceJson:JSON.stringify(f.evidence),recommendation:f.recommendation}))},completedAt:new Date()},include:{findings:true}});
  return NextResponse.json({run:{...run,checks:result.checks,findings:run.findings.map(f=>({...f,evidence:JSON.parse(f.evidenceJson)}))},memoriesUsed:relevant.map(m=>({id:m.id,title:m.title,category:m.category,relevance:m.relevance}))},{status:201});
 }catch(error){console.error("Verification failed",error);return NextResponse.json({error:{code:"VERIFICATION_FAILED",message:"Unable to verify this PR. Confirm PR Impact analysis completed and retry."}},{status:500});}
}
export async function GET(_request:Request,context:{params:Promise<{id:string}>}){
 const {id}=await context.params;const access=await requireProjectAccess(id);if(!access.ok)return access.response;
 const runs=await prisma.verificationRun.findMany({where:{projectId:id},orderBy:{createdAt:"desc"},take:30,include:{findings:{orderBy:[{severity:"asc"},{createdAt:"asc"}]}}});
 return NextResponse.json({runs:runs.map(run=>({...run,checks:JSON.parse(run.checksJson),findings:run.findings.map(f=>({...f,evidence:JSON.parse(f.evidenceJson)}))}))});
}