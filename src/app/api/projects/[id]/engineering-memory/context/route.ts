import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireProjectAccess } from "@/lib/authz";
import { rankMemories } from "@/lib/engineeringMemory/search";
export async function POST(request:Request,context:{params:Promise<{id:string}>}){
 const {id}=await context.params;const access=await requireProjectAccess(id);if(!access.ok)return access.response;
 const body=await request.json().catch(()=>({})) as {task?:string;filePaths?:string[];symbols?:string[];limit?:number};
 const query=[body.task??"",...(Array.isArray(body.filePaths)?body.filePaths.slice(0,30):[]),...(Array.isArray(body.symbols)?body.symbols.slice(0,30):[])].join(" ").slice(0,3000);
 const items=await prisma.engineeringMemory.findMany({where:{projectId:id,status:"accepted"},orderBy:{updatedAt:"desc"},take:300});
 const ranked=rankMemories(items,query,body.limit??12);
 return NextResponse.json({context:ranked.map(m=>({id:m.id,category:m.category,title:m.title,description:m.description,reasoning:m.reasoning,confidence:m.confidence,stale:m.stale,source:{type:m.sourceType,reference:m.sourceRef},evidence:JSON.parse(m.evidenceJson),filePaths:JSON.parse(m.filePathsJson),symbols:JSON.parse(m.symbolsJson),relevance:m.relevance,retrievalReason:"Matched task text, file paths, symbols or accepted engineering knowledge."}))});
}