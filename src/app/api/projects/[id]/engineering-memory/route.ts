import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireProjectAccess } from "@/lib/authz";
import { rankMemories } from "@/lib/engineeringMemory/search";
const categories=["decision","convention","rejected_approach","historical_bug","implementation_note"];
const statuses=["proposed","accepted","superseded","rejected","deprecated"];
export async function GET(request:Request,context:{params:Promise<{id:string}>}){
 const {id}=await context.params;const access=await requireProjectAccess(id);if(!access.ok)return access.response;
 const url=new URL(request.url);const q=(url.searchParams.get("q")??"").slice(0,500);const category=url.searchParams.get("category");const status=url.searchParams.get("status");
 const where={projectId:id,...(category&&categories.includes(category)?{category}:{}),...(status&&statuses.includes(status)?{status}:{})};
 const items=await prisma.engineeringMemory.findMany({where,orderBy:{updatedAt:"desc"},take:300});const result=q?rankMemories(items,q,100):items;
 return NextResponse.json({memories:result.map(m=>({...m,evidence:JSON.parse(m.evidenceJson),filePaths:JSON.parse(m.filePathsJson),symbols:JSON.parse(m.symbolsJson)}))});
}
export async function POST(request:Request,context:{params:Promise<{id:string}>}){
 const {id}=await context.params;const access=await requireProjectAccess(id);if(!access.ok)return access.response;
 const body=await request.json().catch(()=>null) as null|{category?:string;title?:string;description?:string;reasoning?:string;status?:string;confidence?:string;sourceRef?:string;filePaths?:string[];symbols?:string[];evidence?:string[];relatedPr?:number};
 if(!body||!body.title?.trim()||!body.description?.trim()||!categories.includes(body.category??""))return NextResponse.json({error:{code:"INVALID_MEMORY",message:"A title, description and valid category are required."}},{status:400});
 const status=statuses.includes(body.status??"")?body.status!:"proposed";
 const memory=await prisma.engineeringMemory.create({data:{projectId:id,category:body.category!,title:body.title.trim().slice(0,180),description:body.description.trim().slice(0,8000),reasoning:body.reasoning?.slice(0,8000),status,confidence:body.confidence==="inferred"?"inferred":"explicit",sourceType:"developer",sourceRef:body.sourceRef?.slice(0,500),filePathsJson:JSON.stringify(Array.isArray(body.filePaths)?body.filePaths.slice(0,50):[]),symbolsJson:JSON.stringify(Array.isArray(body.symbols)?body.symbols.slice(0,50):[]),evidenceJson:JSON.stringify(Array.isArray(body.evidence)?body.evidence.slice(0,30):[]),relatedPr:typeof body.relatedPr==="number"&&Number.isSafeInteger(body.relatedPr)?body.relatedPr:null}});
 return NextResponse.json({memory},{status:201});
}