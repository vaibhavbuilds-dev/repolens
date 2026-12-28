import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireProjectAccess } from "@/lib/authz";
const allowed=["proposed","accepted","superseded","rejected","deprecated"];
export async function PATCH(request:Request,context:{params:Promise<{id:string;memoryId:string}>}){
 const {id,memoryId}=await context.params;const access=await requireProjectAccess(id);if(!access.ok)return access.response;
 const existing=await prisma.engineeringMemory.findFirst({where:{id:memoryId,projectId:id}});if(!existing)return NextResponse.json({error:{code:"MEMORY_NOT_FOUND",message:"Engineering memory not found."}},{status:404});
 const body=await request.json().catch(()=>({})) as {status?:string;stale?:boolean;title?:string;description?:string;reasoning?:string};const data = {
  status: body.status && allowed.includes(body.status) ? body.status : undefined,
  stale: typeof body.stale === "boolean" ? body.stale : undefined,
  title: typeof body.title === "string" && body.title.trim() ? body.title.trim().slice(0,180) : undefined,
  description: typeof body.description === "string" && body.description.trim() ? body.description.trim().slice(0,8000) : undefined,
  reasoning: typeof body.reasoning === "string" ? body.reasoning.slice(0,8000) : undefined,
  confidence: body.status === "accepted" ? "explicit" : undefined,
  verifiedAt: body.status === "accepted" ? new Date() : undefined
};
 return NextResponse.json({memory:await prisma.engineeringMemory.update({where:{id:memoryId},data})});
}
export async function DELETE(_request:Request,context:{params:Promise<{id:string;memoryId:string}>}){
 const {id,memoryId}=await context.params;const access=await requireProjectAccess(id);if(!access.ok)return access.response;
 const deleted=await prisma.engineeringMemory.deleteMany({where:{id:memoryId,projectId:id}});if(!deleted.count)return NextResponse.json({error:{code:"MEMORY_NOT_FOUND",message:"Engineering memory not found."}},{status:404});
 return NextResponse.json({success:true});
}